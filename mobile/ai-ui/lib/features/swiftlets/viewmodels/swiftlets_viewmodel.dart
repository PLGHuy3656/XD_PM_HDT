import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../models/swiftlets_models.dart';
import '../repositories/swiftlets_repository.dart';

class SwiftletsViewModel extends ChangeNotifier {
  SwiftletsViewModel({
    required this.repository,
    this.enablePolling = true,
  });

  final ISwiftletsRepository repository;
  final bool enablePolling;

  bool _disposed = false;

  // Farm / Zone / Camera hierarchy
  List<Farm> _farms = const [];
  List<Zone> _zones = const [];
  List<CameraDevice> _cameras = const [];

  String? _selectedFarmId;
  String _selectedZoneId = 'ALL';
  String? _selectedCameraId;

  bool _loadingFarms = false;
  bool _loadingCameras = false;
  String? _farmsError;
  String? _camerasError;

  // Camera AI runtime state (tagged by cameraId to prevent cross-camera stale leaks)
  String? _aiCameraId;
  AiSessionState _sessionState = AiSessionState.idle;
  AiStatus? _aiStatus;
  BirdCounts? _birdCounts;
  DetectionFrame? _detectionFrame;
  String? _aiPollError;
  String? _actionError;
  bool _strictFilter = false;
  Uint8List? _frameJpegBytes;
  PredatorAlert? _activePredatorAlert;
  VideoUploadStatus _uploadStatus = VideoUploadStatus.idle;

  // Farm AI events state (tagged by farmId)
  String? _eventsFarmId;
  AiEventsLoadState _eventsState = AiEventsLoadState.idle;
  List<AiEvent> _events = const [];

  // Real-time predator notifications strictly bound to the ACTIVE camera session
  final List<PredatorAlert> _liveNotifications = <PredatorAlert>[];
  final Map<String, DateTime> _lastPredatorNotifiedAt = <String, DateTime>{};
  int _unreadNotificationCount = 0;

  // Polling timers & in-flight guards
  Timer? _statusTimer;
  Timer? _frameTimer;
  Timer? _eventsTimer;
  bool _statusInFlight = false;
  bool _frameInFlight = false;
  bool _eventsInFlight = false;
  int _farmEpoch = 0;
  int _cameraEpoch = 0;

  // Getters
  List<Farm> get farms => _farms;
  List<Zone> get zones => _zones;
  List<CameraDevice> get cameras => _cameras;

  String? get selectedFarmId => _selectedFarmId;
  String get selectedZoneId => _selectedZoneId;
  String? get selectedCameraId => _selectedCameraId;

  bool get loadingFarms => _loadingFarms;
  bool get loadingCameras => _loadingCameras;
  String? get farmsError => _farmsError;
  String? get camerasError => _camerasError;

  List<CameraDevice> get availableCameras {
    if (_selectedZoneId == 'ALL') return _cameras;
    return _cameras.where((c) => c.zoneId == _selectedZoneId).toList();
  }

  CameraDevice? get selectedCamera {
    if (_cameras.isEmpty) return null;
    if (_selectedCameraId != null) {
      for (final cam in _cameras) {
        if (cam.id == _selectedCameraId) return cam;
      }
    }
    final filtered = availableCameras;
    return filtered.isNotEmpty ? filtered.first : _cameras.first;
  }

  AiSessionState get sessionState {
    final cam = selectedCamera;
    if (cam == null) return AiSessionState.none;
    if (_aiCameraId != cam.id) return AiSessionState.loading;
    return _sessionState;
  }

  ResolvedAiCameraView get aiView {
    final cam = selectedCamera;
    if (cam == null) {
      return ResolvedAiCameraView.resolve(
        cameraId: null,
        sessionState: AiSessionState.none,
        status: null,
        counts: null,
        detectionFrame: null,
      );
    }
    final matches = _aiCameraId == cam.id;
    return ResolvedAiCameraView.resolve(
      cameraId: cam.id,
      sessionState: matches ? _sessionState : AiSessionState.loading,
      status: matches ? _aiStatus : null,
      counts: matches ? _birdCounts : null,
      detectionFrame: matches ? _detectionFrame : null,
      pollError: matches ? _aiPollError : null,
    );
  }

  DetectionFrame? get detectionFrame =>
      aiView.running && _aiCameraId == selectedCamera?.id ? _detectionFrame : null;
  Uint8List? get frameJpegBytes =>
      aiView.running && _aiCameraId == selectedCamera?.id ? _frameJpegBytes : null;
  PredatorAlert? get activePredatorAlert =>
      aiView.running ? _activePredatorAlert : null;
  bool get strictFilter => _strictFilter;
  String? get actionError => _actionError;
  VideoUploadStatus get uploadStatus => _uploadStatus;

  AiEventsLoadState get eventsState {
    if (_selectedFarmId == null) return AiEventsLoadState.idle;
    if (_eventsFarmId != _selectedFarmId) return AiEventsLoadState.loading;
    return _eventsState;
  }

  List<AiEvent> get events {
    if (_selectedFarmId == null || _eventsFarmId != _selectedFarmId) {
      return const [];
    }
    return _events;
  }

  List<PredatorAlert> get liveNotifications =>
      List.unmodifiable(_liveNotifications);

  /// Only non-zero when an active camera session has detected new predators.
  int get unreadNotificationCount =>
      aiView.running ? _unreadNotificationCount : 0;

  void markNotificationsRead() {
    if (_unreadNotificationCount == 0) return;
    _unreadNotificationCount = 0;
    _notify();
  }

  void clearLiveNotifications() {
    _liveNotifications.clear();
    _lastPredatorNotifiedAt.clear();
    _activePredatorAlert = null;
    _unreadNotificationCount = 0;
    _notify();
  }

  void resetForLoggedOut() {
    _farmEpoch += 1;
    _stopAllPolling();
    _farms = const [];
    _zones = const [];
    _cameras = const [];
    _selectedFarmId = null;
    _selectedZoneId = 'ALL';
    _selectedCameraId = null;
    _farmsError = null;
    _camerasError = null;
    _loadingFarms = false;
    _loadingCameras = false;
    _eventsFarmId = null;
    _eventsState = AiEventsLoadState.idle;
    _events = const [];
    _liveNotifications.clear();
    _lastPredatorNotifiedAt.clear();
    _unreadNotificationCount = 0;
    _resetCameraRuntime();
    _sessionState = AiSessionState.idle;
    _notify();
  }

  Map<String, String> get cameraNameMap => {
        for (final c in _cameras) c.id: c.displayLabel,
      };

  Map<String, String> get zoneNameMap => {
        for (final z in _zones) z.id: z.name,
      };

  String get headerStatusText {
    if (_cameras.isEmpty) return 'Chưa có camera AI';
    final view = aiView;
    if (sessionState == AiSessionState.unavailable) {
      return 'AI Service không khả dụng';
    }
    if (view.running) {
      return 'AI đang xử lý · ${view.source.shortLabel}';
    }
    if (view.completed) {
      return 'AI đã xử lý xong video tải lên';
    }
    return 'Camera chưa có phiên AI';
  }

  bool get isHeaderStatusOnline => _cameras.isNotEmpty && aiView.running;

  Future<void> initialize() async {
    _loadingFarms = true;
    _farmsError = null;
    _notify();
    try {
      final list = await repository.getFarms();
      if (_disposed) return;
      _farms = list;
      if (_farms.isNotEmpty) {
        await selectFarm(_farms.first.id);
      } else {
        _selectedFarmId = null;
        _zones = const [];
        _cameras = const [];
        _stopAllPolling();
      }
    } on ApiError catch (e) {
      if (_disposed) return;
      _farmsError = e.message;
    } catch (e) {
      if (_disposed) return;
      _farmsError = 'Không tải được danh sách nhà yến: $e';
    } finally {
      _loadingFarms = false;
      _notify();
    }
  }

  Future<void> selectFarm(String farmId) async {
    _farmEpoch += 1;
    final epoch = _farmEpoch;

    _selectedFarmId = farmId;
    _selectedZoneId = 'ALL';
    _selectedCameraId = null;
    _zones = const [];
    _cameras = const [];
    _camerasError = null;
    _loadingCameras = true;
    _liveNotifications.clear();
    _lastPredatorNotifiedAt.clear();
    _unreadNotificationCount = 0;
    _resetCameraRuntime();
    _stopAllPolling();
    _notify();

    // Start farm AI events polling
    _startEventsPolling(farmId);

    try {
      final results = await Future.wait([
        repository.getFarmZones(farmId),
        repository.getCameras(farmId: farmId),
      ]);
      if (_disposed || epoch != _farmEpoch) return;
      _zones = results[0] as List<Zone>;
      _cameras = results[1] as List<CameraDevice>;
      if (_cameras.isNotEmpty) {
        _selectedCameraId = _cameras.first.id;
        _startCameraPolling(_selectedCameraId!);
      }
    } on ApiError catch (e) {
      if (_disposed || epoch != _farmEpoch) return;
      _camerasError = e.isUnavailable
          ? 'Chưa kết nối dịch vụ AI Vision / Camera. Dữ liệu đếm chim sẽ hiển thị khi dịch vụ hoạt động trở lại.'
          : e.message;
    } catch (e) {
      if (_disposed || epoch != _farmEpoch) return;
      _camerasError = 'Không thể tải thông tin camera AI: $e';
    } finally {
      if (!_disposed && epoch == _farmEpoch) {
        _loadingCameras = false;
        _notify();
      }
    }
  }

  void selectZone(String nextZoneId) {
    _selectedZoneId = nextZoneId;
    final matching = _cameras.where(
      (c) => nextZoneId == 'ALL' || c.zoneId == nextZoneId,
    );
    if (matching.isNotEmpty && matching.first.id != _selectedCameraId) {
      selectCamera(matching.first.id);
      return;
    }
    _notify();
  }

  void selectCamera(String nextCameraId) {
    if (_selectedCameraId == nextCameraId) return;
    _selectedCameraId = nextCameraId;
    _resetCameraRuntime();
    _stopCameraPolling();
    _startCameraPolling(nextCameraId);
    _notify();
  }

  Future<void> refreshAll() async {
    if (_selectedFarmId != null) {
      await selectFarm(_selectedFarmId!);
    } else {
      await initialize();
    }
  }

  Future<void> startSample15s() async {
    final cam = selectedCamera;
    if (cam == null) return;
    _actionError = null;
    _activePredatorAlert = null;
    _uploadStatus = VideoUploadStatus.idle;
    _notify();
    try {
      await repository.startSession(cam.id, 'SAMPLE_15S');
      await _pollCameraRuntimeOnce(cam.id, _cameraEpoch);
    } on ApiError catch (e) {
      _actionError = e.message;
      _notify();
    } catch (e) {
      _actionError = 'Không khởi chạy được video mẫu 15s: $e';
      _notify();
    }
  }

  Future<void> startDemoVideo() async {
    final cam = selectedCamera;
    if (cam == null) return;
    _actionError = null;
    _activePredatorAlert = null;
    _uploadStatus = VideoUploadStatus.idle;
    _notify();
    try {
      await repository.startSession(cam.id, 'DEMO_VIDEO');
      await _pollCameraRuntimeOnce(cam.id, _cameraEpoch);
    } on ApiError catch (e) {
      _actionError = e.message;
      _notify();
    } catch (e) {
      _actionError = 'Không khởi chạy được video kiểm thử: $e';
      _notify();
    }
  }

  Future<void> uploadLocalVideo({
    required String fileName,
    required Uint8List bytes,
  }) async {
    final cam = selectedCamera;
    if (cam == null) return;
    _actionError = null;
    _activePredatorAlert = null;

    final sizeMb = ((bytes.length / (1024 * 1024)) * 10).round() / 10;
    final isMp4 = fileName.toLowerCase().endsWith('.mp4');
    if (!isMp4) {
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.error,
        fileName: fileName,
        sizeMb: sizeMb,
        error: 'Định dạng không hỗ trợ — chỉ nhận video MP4.',
      );
      _notify();
      return;
    }
    if (bytes.length > AppConfig.maxUploadBytes) {
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.error,
        fileName: fileName,
        sizeMb: sizeMb,
        error: 'File vượt dung lượng cho phép (tối đa 64 MB).',
      );
      _notify();
      return;
    }

    _stopFramePolling();
    _frameJpegBytes = null;
    _uploadStatus = VideoUploadStatus(
      state: VideoUploadState.uploading,
      fileName: fileName,
      sizeMb: sizeMb,
    );
    _notify();

    try {
      await repository.uploadVideo(cam.id, bytes);
      if (_disposed) return;
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.processing,
        fileName: fileName,
        sizeMb: sizeMb,
      );
      _notify();
      await _pollCameraRuntimeOnce(cam.id, _cameraEpoch);
    } on ApiError catch (e) {
      if (_disposed) return;
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.error,
        fileName: fileName,
        sizeMb: sizeMb,
        error: _uploadErrorText(e),
      );
      _notify();
      await _pollCameraRuntimeOnce(cam.id, _cameraEpoch);
    } catch (e) {
      if (_disposed) return;
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.error,
        fileName: fileName,
        sizeMb: sizeMb,
        error: 'Tải video lên thất bại (lỗi mạng).',
      );
      _notify();
    }
  }

  Future<void> toggleStrictFilter() async {
    final cam = selectedCamera;
    _strictFilter = !_strictFilter;
    _notify();
    if (cam == null) return;
    try {
      await repository.setCameraFilter(cam.id, _strictFilter);
    } catch (_) {
      // Matches web: if session not started yet, keep local toggle state
    }
  }

  Future<void> stopSession() async {
    final cam = selectedCamera;
    if (cam == null) return;
    _actionError = null;
    _activePredatorAlert = null;
    _stopFramePolling();
    _frameJpegBytes = null;
    if (_uploadStatus.state == VideoUploadState.processing ||
        _uploadStatus.state == VideoUploadState.uploading) {
      _uploadStatus = VideoUploadStatus(
        state: VideoUploadState.cancelled,
        fileName: _uploadStatus.fileName,
        sizeMb: _uploadStatus.sizeMb,
        error: 'Phiên phân tích video đã bị hủy.',
      );
    }
    _notify();
    try {
      await repository.stopSession(cam.id);
    } on ApiError catch (e) {
      if (!e.isNotFound) {
        _actionError = e.message;
      }
    } catch (e) {
      _actionError = 'Không dừng được phiên AI: $e';
    }
    await _pollCameraRuntimeOnce(cam.id, _cameraEpoch);
  }

  void dismissPredatorAlert() {
    _activePredatorAlert = null;
    _notify();
  }

  void _resetCameraRuntime() {
    _cameraEpoch += 1;
    _aiCameraId = null;
    _sessionState = AiSessionState.loading;
    _aiStatus = null;
    _birdCounts = null;
    _detectionFrame = null;
    _aiPollError = null;
    _actionError = null;
    _frameJpegBytes = null;
    _activePredatorAlert = null;
    _liveNotifications.clear();
    _lastPredatorNotifiedAt.clear();
    _unreadNotificationCount = 0;
    _uploadStatus = VideoUploadStatus.idle;
  }

  void _startCameraPolling(String cameraId) {
    final epoch = _cameraEpoch;
    _pollCameraRuntimeOnce(cameraId, epoch);
    if (!enablePolling) return;
    _statusTimer?.cancel();
    _statusTimer = Timer.periodic(
      AppConfig.statusPollInterval,
      (_) => _pollCameraRuntimeOnce(cameraId, epoch),
    );
  }

  Future<void> _pollCameraRuntimeOnce(String cameraId, int epoch) async {
    if (_disposed || _statusInFlight || epoch != _cameraEpoch) return;
    _statusInFlight = true;
    try {
      AiStatus? statusResult;
      Object? statusErr;
      BirdCounts? countsResult;
      DetectionFrame? detectionsResult;

      await Future.wait([
        () async {
          try {
            statusResult = await repository.getCameraStatus(cameraId);
          } catch (e) {
            statusErr = e;
          }
        }(),
        () async {
          try {
            countsResult = await repository.getLatestBirdCounts(cameraId);
          } catch (_) {
            countsResult = null;
          }
        }(),
        () async {
          try {
            detectionsResult = await repository.getLatestDetections(cameraId);
          } catch (_) {
            detectionsResult = null;
          }
        }(),
      ]);

      if (_disposed || epoch != _cameraEpoch) return;

      final nextSessionState = statusResult != null
          ? AiSessionState.active
          : _classifyStatusError(statusErr);
      final err = statusErr;

      _aiCameraId = cameraId;
      _sessionState = nextSessionState;
      _aiStatus = statusResult;
      _birdCounts = countsResult;
      _detectionFrame = detectionsResult;
      _aiPollError = err != null && nextSessionState != AiSessionState.none
          ? (err is ApiError ? err.message : 'AI error')
          : null;

      // Only raise real-time predator alerts / bell +1 while an AI session is actively RUNNING
      // (never from stale detections of an OFFLINE/stopped session).
      final isSessionRunning = aiView.running;
      if (isSessionRunning && detectionsResult != null) {
        final predators =
            detectionsResult!.detections.where((d) => d.isPredator).toList();
        if (predators.isNotEmpty) {
          final now = DateTime.now();
          for (final p in predators) {
            final cls = p.objectClass.toLowerCase();
            final trackPart = p.displayTrackId ?? 0;
            final dedupKey = '${cls}_$trackPart';
            final lastSeen = _lastPredatorNotifiedAt[dedupKey];
            // Sync 1:1 with live bounding box detections, deduplicated per predator track (4s cooldown)
            if (lastSeen == null ||
                now.difference(lastSeen) >= const Duration(seconds: 4)) {
              _lastPredatorNotifiedAt[dedupKey] = now;
              final alert = PredatorAlert(
                predatorClass: cls,
                title: cls == 'rat'
                    ? 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN CHUỘT (RAT)'
                    : 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN RẮN (SNAKE)',
                confidencePercent: (p.confidence * 100).round(),
                frameId: detectionsResult!.frameId,
                capturedAt: detectionsResult!.capturedAt ?? now,
              );
              _activePredatorAlert = alert;
              _liveNotifications.insert(0, alert);
              if (_liveNotifications.length > 30) {
                _liveNotifications.removeLast();
              }
              _unreadNotificationCount += 1;
            }
          }
        }
      } else if (!isSessionRunning) {
        _activePredatorAlert = null;
        _liveNotifications.clear();
        _lastPredatorNotifiedAt.clear();
        _unreadNotificationCount = 0;
      }

      _syncFramePolling(cameraId, epoch);
      _notify();
    } finally {
      _statusInFlight = false;
    }
  }

  void _syncFramePolling(String cameraId, int epoch) {
    final view = aiView;
    final shouldStreamJpeg = view.running &&
        (view.sourceMode == 'SAMPLE_15S' || view.sourceMode == 'DEMO_VIDEO');

    if (!shouldStreamJpeg) {
      _stopFramePolling();
      _frameJpegBytes = null;
      return;
    }
    if (!enablePolling) return;
    if (_frameTimer != null) return;

    _fetchFrameOnce(cameraId, epoch);
    _frameTimer = Timer.periodic(
      AppConfig.framePollInterval,
      (_) => _fetchFrameOnce(cameraId, epoch),
    );
  }

  Future<void> _fetchFrameOnce(String cameraId, int epoch) async {
    if (_disposed || _frameInFlight || epoch != _cameraEpoch) return;
    _frameInFlight = true;
    try {
      final bytes = await repository.getCameraFrameJpeg(cameraId);
      if (_disposed || epoch != _cameraEpoch) return;
      if (bytes != null && bytes.isNotEmpty) {
        _frameJpegBytes = bytes;
        _notify();
      }
    } catch (_) {
      // Ignore transient frame fetch cancellation/errors
    } finally {
      _frameInFlight = false;
    }
  }

  void _startEventsPolling(String farmId) {
    _eventsTimer?.cancel();
    _pollEventsOnce(farmId);
    if (!enablePolling) return;
    _eventsTimer = Timer.periodic(
      AppConfig.eventsPollInterval,
      (_) => _pollEventsOnce(farmId),
    );
  }

  Future<void> _pollEventsOnce(String farmId) async {
    if (_disposed || _eventsInFlight || _selectedFarmId != farmId) return;
    _eventsInFlight = true;
    try {
      final list = await repository.getFarmAiEvents(farmId, limit: 20);
      if (_disposed || _selectedFarmId != farmId) return;
      _eventsFarmId = farmId;
      _events = list;
      _eventsState =
          list.isEmpty ? AiEventsLoadState.empty : AiEventsLoadState.ok;
      _notify();
    } on ApiError catch (e) {
      if (_disposed || _selectedFarmId != farmId) return;
      _eventsFarmId = farmId;
      _events = const [];
      if (e.isUnauthorized || e.isForbidden) {
        _eventsState = AiEventsLoadState.forbidden;
      } else if (e.isUnavailable) {
        _eventsState = AiEventsLoadState.unavailable;
      } else {
        _eventsState = AiEventsLoadState.error;
      }
      _notify();
    } catch (_) {
      if (_disposed || _selectedFarmId != farmId) return;
      _eventsFarmId = farmId;
      _events = const [];
      _eventsState = AiEventsLoadState.error;
      _notify();
    } finally {
      _eventsInFlight = false;
    }
  }

  AiSessionState _classifyStatusError(Object? err) {
    if (err is ApiError) {
      if (err.isNotFound) return AiSessionState.none;
      if (err.isUnauthorized || err.isForbidden) {
        return AiSessionState.forbidden;
      }
      if (err.isUnavailable) return AiSessionState.unavailable;
    }
    return AiSessionState.error;
  }

  String _uploadErrorText(ApiError e) {
    return switch (e.statusCode) {
      413 => 'File vượt dung lượng cho phép (tối đa 64 MB).',
      415 => 'Định dạng không hỗ trợ — chỉ nhận video MP4.',
      403 => 'Không có quyền phân tích video trên camera này.',
      429 => 'Đang có quá nhiều phiên phân tích video, vui lòng thử lại sau.',
      502 || 503 => 'AI Service không khả dụng.',
      504 => 'AI Service không phản hồi.',
      400 => e.message.isNotEmpty ? e.message : 'Video hỏng hoặc không đọc được.',
      _ => e.message,
    };
  }

  void _stopFramePolling() {
    _frameTimer?.cancel();
    _frameTimer = null;
  }

  void _stopCameraPolling() {
    _statusTimer?.cancel();
    _statusTimer = null;
    _stopFramePolling();
  }

  void _stopAllPolling() {
    _stopCameraPolling();
    _eventsTimer?.cancel();
    _eventsTimer = null;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _stopAllPolling();
    super.dispose();
  }
}
