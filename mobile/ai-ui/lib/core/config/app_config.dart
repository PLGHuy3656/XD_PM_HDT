import 'package:flutter/foundation.dart';

/// Environment configuration for SwiftletCare Mobile.
///
/// Pass `--dart-define=API_BASE_URL=http://10.0.2.2:58000` (Android Emulator)
/// or `--dart-define=API_BASE_URL=http://127.0.0.1:58000` (Windows / Web).
class AppConfig {
  const AppConfig._();

  static const String _envApiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  /// Default Gateway URL resolved by runtime platform when API_BASE_URL is omitted.
  /// - Android Emulator: `http://10.0.2.2:58000` (INT05) or `48000` (INT04)
  /// - Windows Desktop / Web: `http://127.0.0.1:58000`
  static String get defaultApiBaseUrl {
    if (_envApiBaseUrl.trim().isNotEmpty) {
      return _normalizeBaseUrl(_envApiBaseUrl);
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:58000';
    }
    return 'http://127.0.0.1:58000';
  }

  static String normalizeBaseUrl(String raw) => _normalizeBaseUrl(raw);

  static String _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.endsWith('/')) {
      return trimmed.substring(0, trimmed.length - 1);
    }
    return trimmed;
  }

  /// Max local MP4 upload size (64 MB) matching Gateway & AI Service limits.
  static const int maxUploadBytes = 64 * 1024 * 1024;

  /// Polling intervals matching `useCameraAiRuntime.js` and `useFarmAiEvents.js`.
  static const Duration statusPollInterval = Duration(seconds: 1);
  static const Duration framePollInterval = Duration(milliseconds: 200);
  static const Duration eventsPollInterval = Duration(seconds: 5);

  /// Default HTTP timeouts.
  static const Duration defaultTimeout = Duration(seconds: 12);
  static const Duration frameTimeout = Duration(seconds: 4);
  static const Duration uploadTimeout = Duration(seconds: 90);
}
