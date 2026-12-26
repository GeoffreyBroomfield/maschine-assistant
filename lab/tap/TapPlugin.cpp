// SPDX-License-Identifier: MIT
// Tap: a pass-through VST3 effect for Maschine+ that copies the audio it receives into a
// lock-free ring buffer and sends it as UDP packets over the USB Ethernet link.
//
// Wire format, little-endian:
//   struct Header { char magic[4] = "MTAP"; uint32_t seq; uint32_t firstFrame;
//                   uint32_t sampleRate; uint16_t channels; uint16_t frames; }   (20 bytes)
//   float32 interleaved frames, channels = 2 (left, right)
//
// The destination is fixed for the proof of concept: the Mac's USB Ethernet address.

#include "vst/ParamEffect.h"
#include "vst/State.h"

#include "pluginterfaces/base/fstrdefs.h"
#include "public.sdk/source/main/pluginfactory.h"

#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <thread>
#include <vector>

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace tap {

enum Param : ParamID {
    kStream,
    kNumParams
};

inline const std::array<lab::vst::ParamSpec, kNumParams> kParams = {{
    {STR16("Stream"), STR16("Stream"), STR16("%"), lab::vst::Scale::Linear, lab::vst::Display::Percent, 0.0, 1.0, 1.0},
}};

const FUID kClassId(0x7A9E3F12, 0x4B0C11D8, 0xA35C0D71, 0x9E2B6F44);
constexpr const char *kVendor = "Geoffrey Broomfield";
constexpr const char *kName = "Tap";

constexpr uint32_t kStateMagic = lab::vst::stateMagic('T', 'A', 'P', '1');
constexpr uint32_t kStateVersion = 1;

constexpr const char *kDestIp = "192.168.99.89";
constexpr uint16_t kDestPort = 30193;

constexpr uint32_t kRingFrames = 16384; // ~0.34 s at 48 kHz; the sender keeps it near empty
constexpr uint32_t kRingMask = kRingFrames - 1;
constexpr uint32_t kMaxFrames = 128;    // one 1024-byte payload; matches the engine's block

#pragma pack(push, 1)
struct Header
{
    char magic[4];
    uint32_t seq;
    uint32_t firstFrame;
    uint32_t sampleRate;
    uint16_t channels;
    uint16_t frames;
};
#pragma pack(pop)
static_assert(sizeof(Header) == 20, "Tap header layout");

class Ring
{
public:
    void reset()
    {
        write_.store(0, std::memory_order_relaxed);
        read_.store(0, std::memory_order_relaxed);
        dropped_.store(0, std::memory_order_relaxed);
    }

    void push(const float *left, const float *right, uint32_t frames)
    {
        const uint64_t w = write_.load(std::memory_order_relaxed);
        const uint64_t r = read_.load(std::memory_order_acquire);
        const uint64_t want = std::min<uint64_t>(frames, kRingFrames - (w - r));
        for (uint64_t i = 0; i < want; ++i) {
            const uint32_t at = static_cast<uint32_t>((w + i) & kRingMask) * 2;
            buffer_[at] = left[i];
            buffer_[at + 1] = right[i];
        }
        write_.store(w + want, std::memory_order_release);
        if (want < frames)
            dropped_.fetch_add(frames - static_cast<uint32_t>(want), std::memory_order_relaxed);
    }

    uint32_t pop(float *interleaved, uint32_t maxFrames)
    {
        const uint64_t r = read_.load(std::memory_order_relaxed);
        const uint64_t w = write_.load(std::memory_order_acquire);
        const uint32_t frames = static_cast<uint32_t>(std::min<uint64_t>(w - r, maxFrames));
        if (frames == 0)
            return 0;
        // Copy in at most two parts: a block that wraps the end of the ring is not contiguous.
        const uint32_t start = static_cast<uint32_t>(r & kRingMask);
        const uint32_t first = std::min(frames, kRingFrames - start);
        std::memcpy(interleaved, &buffer_[start * 2], first * 2 * sizeof(float));
        if (first < frames)
            std::memcpy(interleaved + first * 2, &buffer_[0], (frames - first) * 2 * sizeof(float));
        read_.store(r + frames, std::memory_order_release);
        return frames;
    }

private:
    std::array<float, kRingFrames * 2> buffer_{};
    std::atomic<uint64_t> write_{0};
    std::atomic<uint64_t> read_{0};
    std::atomic<uint32_t> dropped_{0};
};

class Plugin : public lab::vst::ParamEffect
{
public:
    Plugin() : ParamEffect(kParams, kStateMagic, kStateVersion) {}
    ~Plugin() override { stopStream(); }

    static FUnknown *createInstance(void *) { return static_cast<IAudioProcessor *>(new Plugin); }

    tresult PLUGIN_API initialize(FUnknown *context) override
    {
        const tresult result = ParamEffect::initialize(context);
        if (result != kResultOk)
            return result;
        addAudioInput(STR16("Stereo In"), SpeakerArr::kStereo);
        addAudioOutput(STR16("Stereo Out"), SpeakerArr::kStereo);
        return kResultOk;
    }

    tresult PLUGIN_API setBusArrangements(SpeakerArrangement *inputs, int32 numIns, SpeakerArrangement *outputs,
                                          int32 numOuts) override
    {
        if (numIns == 1 && numOuts == 1 && outputs[0] == SpeakerArr::kStereo
            && (inputs[0] == SpeakerArr::kStereo || inputs[0] == SpeakerArr::kMono))
            return ParamEffect::setBusArrangements(inputs, 1, outputs, 1);
        return kResultFalse;
    }

    tresult PLUGIN_API canProcessSampleSize(int32 size) override
    {
        return size == kSample32 ? kResultTrue : kResultFalse;
    }

    tresult PLUGIN_API setupProcessing(ProcessSetup &setup) override
    {
        sampleRate_.store(setup.sampleRate, std::memory_order_relaxed);
        return ParamEffect::setupProcessing(setup);
    }

    tresult PLUGIN_API setActive(TBool state) override
    {
        if (state)
            startStream();
        else
            stopStream();
        ring_.reset();
        return ParamEffect::setActive(state);
    }

    tresult PLUGIN_API process(ProcessData &data) override
    {
        applyParameterChanges(data.inputParameterChanges);
        if (data.numSamples <= 0 || data.numOutputs < 1 || data.outputs[0].numChannels < 2)
            return kResultOk;

        float *outLeft = data.outputs[0].channelBuffers32[0];
        float *outRight = data.outputs[0].channelBuffers32[1];
        const bool hasInput = data.numInputs >= 1 && data.inputs[0].numChannels >= 1;
        const uint32_t frames = static_cast<uint32_t>(data.numSamples);

        if (hasInput) {
            const float *inLeft = data.inputs[0].channelBuffers32[0];
            const float *inRight = data.inputs[0].numChannels >= 2 ? data.inputs[0].channelBuffers32[1] : inLeft;
            if (inLeft != outLeft)
                std::memcpy(outLeft, inLeft, frames * sizeof(float));
            if (inRight != outRight)
                std::memcpy(outRight, inRight, frames * sizeof(float));
            if (plain(kStream) >= 0.5)
                ring_.push(outLeft, outRight, frames);
        } else {
            std::memset(outLeft, 0, frames * sizeof(float));
            std::memset(outRight, 0, frames * sizeof(float));
        }
        data.outputs[0].silenceFlags = 0;
        return kResultOk;
    }

private:
    void startStream()
    {
        if (running_.exchange(true))
            return;
        ring_.reset();
        socket_ = ::socket(AF_INET, SOCK_DGRAM, 0);
        if (socket_ >= 0) {
            int sndbuf = 4 * 1024 * 1024;
            ::setsockopt(socket_, SOL_SOCKET, SO_SNDBUF, &sndbuf, sizeof(sndbuf));
            std::memset(&destination_, 0, sizeof(destination_));
            destination_.sin_family = AF_INET;
            destination_.sin_port = htons(kDestPort);
            ::inet_pton(AF_INET, kDestIp, &destination_.sin_addr);
        }
        sender_ = std::thread([this] { sendLoop(); });
    }

    void stopStream()
    {
        if (!running_.exchange(false))
            return;
        if (sender_.joinable())
            sender_.join();
        if (socket_ >= 0) {
            ::close(socket_);
            socket_ = -1;
        }
    }

    void sendLoop()
    {
        std::array<float, kMaxFrames * 2> frames{};
        std::array<uint8_t, sizeof(Header) + kMaxFrames * 2 * sizeof(float)> packet{};
        uint32_t seq = 0;
        uint32_t firstFrame = 0;
        while (running_.load(std::memory_order_relaxed)) {
            const uint32_t got = ring_.pop(frames.data(), kMaxFrames);
            if (got == 0) {
                std::this_thread::sleep_for(std::chrono::milliseconds(1));
                continue;
            }
            Header header{};
            std::memcpy(header.magic, "MTAP", 4);
            header.seq = seq++;
            header.firstFrame = firstFrame;
            header.sampleRate = static_cast<uint32_t>(sampleRate_.load(std::memory_order_relaxed));
            header.channels = 2;
            header.frames = static_cast<uint16_t>(got);
            std::memcpy(packet.data(), &header, sizeof(header));
            std::memcpy(packet.data() + sizeof(header), frames.data(), got * 2 * sizeof(float));
            if (socket_ >= 0)
                ::sendto(socket_, packet.data(), sizeof(header) + got * 2 * sizeof(float), MSG_DONTWAIT,
                         reinterpret_cast<const sockaddr *>(&destination_), sizeof(destination_));
            firstFrame += got;
        }
    }

    Ring ring_;
    std::atomic<bool> running_{false};
    std::atomic<double> sampleRate_{48000.0};
    std::thread sender_;
    int socket_ = -1;
    sockaddr_in destination_{};
};

} // namespace tap

BEGIN_FACTORY_DEF(tap::kVendor, "", "")
DEF_CLASS2(INLINE_UID_FROM_FUID(tap::kClassId), PClassInfo::kManyInstances, kVstAudioEffectClass, tap::kName, 0, "Fx",
           LAB_PLUGIN_VERSION, kVstVersionString, tap::Plugin::createInstance)
END_FACTORY
