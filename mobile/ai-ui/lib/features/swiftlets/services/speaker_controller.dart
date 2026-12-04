import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';

enum SpeakerChannelId {
  call,
  lullaby,
}

enum SpeakerPlaybackStatus {
  stopped,
  playing,
  error,
}

class SpeakerChannelMeta {
  const SpeakerChannelMeta({
    required this.id,
    required this.name,
    required this.description,
    required this.assetPath,
    required this.defaultVolume,
  });

  final SpeakerChannelId id;
  final String name;
  final String description;
  final String assetPath;
  final int defaultVolume;

  static const call = SpeakerChannelMeta(
    id: SpeakerChannelId.call,
    name: 'Loa gọi đàn (Loa ngoài)',
    description: 'Kênh dẫn dụ chim yến từ ngoài trời bay về cửa thu chim.',
    assetPath: 'audio/call.wav',
    defaultVolume: 75,
  );

  static const lullaby = SpeakerChannelMeta(
    id: SpeakerChannelId.lullaby,
    name: 'Loa ru trong nhà (Loa trong)',
    description: 'Kênh âm thanh trong phòng lượn & phòng làm tổ giữ đàn ổn định.',
    assetPath: 'audio/lullaby.wav',
    defaultVolume: 60,
  );

  static SpeakerChannelMeta forChannel(SpeakerChannelId id) {
    return id == SpeakerChannelId.call ? call : lullaby;
  }
}

class SpeakerChannelState {
  const SpeakerChannelState({
    required this.status,
    required this.volume,
    this.sourceType,
    this.error,
  });

  final SpeakerPlaybackStatus status;
  final int volume; // 0..100
  final String? sourceType;
  final String? error;

  bool get isPlaying => status == SpeakerPlaybackStatus.playing;

  String get statusCode => switch (status) {
        SpeakerPlaybackStatus.stopped => 'STOPPED',
        SpeakerPlaybackStatus.playing => 'PLAYING',
        SpeakerPlaybackStatus.error => 'ERROR',
      };

  SpeakerChannelState copyWith({
    SpeakerPlaybackStatus? status,
    int? volume,
    String? sourceType,
    bool clearSourceType = false,
    String? error,
    bool clearError = false,
  }) {
    return SpeakerChannelState(
      status: status ?? this.status,
      volume: volume ?? this.volume,
      sourceType: clearSourceType ? null : (sourceType ?? this.sourceType),
      error: clearError ? null : (error ?? this.error),
    );
  }
}

/// Abstract Speaker Controller contract (OOP abstraction matching `speakerController.js`).
abstract interface class ISpeakerController implements Listenable {
  String get mode;
  SpeakerChannelState stateFor(SpeakerChannelId channelId);
  Future<void> play(SpeakerChannelId channelId);
  Future<void> stop(SpeakerChannelId channelId);
  Future<void> toggle(SpeakerChannelId channelId);
  Future<void> setVolume(SpeakerChannelId channelId, int volume);
  Future<void> stopAll();
  void dispose();
}

/// Local Demo implementation (`LOCAL_DEMO`): plays real local audio assets via `audioplayers`
/// with live volume control (0-100%). Never fabricates IoT hardware ACK responses.
class LocalSpeakerController extends ChangeNotifier
    implements ISpeakerController {
  LocalSpeakerController({AudioPlayer? player}) : _player = player ?? AudioPlayer();

  final AudioPlayer _player;
  bool _disposed = false;

  final Map<SpeakerChannelId, SpeakerChannelState> _states = {
    SpeakerChannelId.call: SpeakerChannelState(
      status: SpeakerPlaybackStatus.stopped,
      volume: SpeakerChannelMeta.call.defaultVolume,
    ),
    SpeakerChannelId.lullaby: SpeakerChannelState(
      status: SpeakerPlaybackStatus.stopped,
      volume: SpeakerChannelMeta.lullaby.defaultVolume,
    ),
  };

  @override
  String get mode => 'LOCAL_DEMO';

  @override
  SpeakerChannelState stateFor(SpeakerChannelId channelId) => _states[channelId]!;

  @override
  Future<void> play(SpeakerChannelId channelId) async {
    if (_disposed) return;
    final meta = SpeakerChannelMeta.forChannel(channelId);
    final other = channelId == SpeakerChannelId.call
        ? SpeakerChannelId.lullaby
        : SpeakerChannelId.call;

    if (_states[other]!.isPlaying) {
      _states[other] = _states[other]!.copyWith(
        status: SpeakerPlaybackStatus.stopped,
        clearSourceType: true,
        clearError: true,
      );
    }

    try {
      await _player.stop();
      await _player.setReleaseMode(ReleaseMode.loop);
      await _player.setVolume(_states[channelId]!.volume / 100.0);
      await _player.play(AssetSource(meta.assetPath));
      if (_disposed) return;
      _states[channelId] = _states[channelId]!.copyWith(
        status: SpeakerPlaybackStatus.playing,
        sourceType: 'LOCAL_WAV_ASSET',
        clearError: true,
      );
    } catch (e) {
      if (_disposed) return;
      _states[channelId] = _states[channelId]!.copyWith(
        status: SpeakerPlaybackStatus.error,
        clearSourceType: true,
        error: 'Không phát được âm thanh cục bộ: $e',
      );
    }
    notifyListeners();
  }

  @override
  Future<void> stop(SpeakerChannelId channelId) async {
    if (_disposed) return;
    final wasPlaying = _states[channelId]!.isPlaying;
    if (wasPlaying) {
      try {
        await _player.stop();
      } catch (_) {
        // ignore audio stop errors
      }
    }
    if (_disposed) return;
    _states[channelId] = _states[channelId]!.copyWith(
      status: SpeakerPlaybackStatus.stopped,
      clearSourceType: true,
      clearError: true,
    );
    notifyListeners();
  }

  @override
  Future<void> toggle(SpeakerChannelId channelId) {
    if (_states[channelId]!.isPlaying) {
      return stop(channelId);
    }
    return play(channelId);
  }

  @override
  Future<void> setVolume(SpeakerChannelId channelId, int rawVolume) async {
    if (_disposed) return;
    final clamped = rawVolume.clamp(0, 100);
    _states[channelId] = _states[channelId]!.copyWith(volume: clamped);
    if (_states[channelId]!.isPlaying) {
      try {
        await _player.setVolume(clamped / 100.0);
      } catch (_) {
        // ignore live volume update errors
      }
    }
    notifyListeners();
  }

  @override
  Future<void> stopAll() async {
    if (_disposed) return;
    try {
      await _player.stop();
    } catch (_) {
      // ignore
    }
    if (_disposed) return;
    for (final id in SpeakerChannelId.values) {
      _states[id] = _states[id]!.copyWith(
        status: SpeakerPlaybackStatus.stopped,
        clearSourceType: true,
        clearError: true,
      );
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _player.stop().catchError((_) {});
    _player.dispose().catchError((_) {});
    super.dispose();
  }
}

/// Passive stub documenting future physical IoT relay/amplifier hardware control.
class IoTSpeakerControllerStub {
  const IoTSpeakerControllerStub();

  String get mode => 'IOT_HARDWARE_STUB';
  bool get connected => false;
  String get note =>
      'Chưa kết nối relay/ampli phần cứng (IoTSpeakerController: Stub).';
}
