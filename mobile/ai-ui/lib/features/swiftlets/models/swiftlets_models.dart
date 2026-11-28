class Farm {
  const Farm({
    required this.id,
    required this.code,
    required this.name,
    this.address,
    this.status,
  });

  final String id;
  final String code;
  final String name;
  final String? address;
  final String? status;

  String get displayLabel => code.isNotEmpty ? '$code · $name' : name;

  factory Farm.fromJson(Map<String, dynamic> json) {
    final id = (json['farm_id'] ?? json['id'] ?? '').toString();
    final code = (json['farm_code'] ?? json['code'] ?? '').toString();
    final name = (json['farm_name'] ?? json['name'] ?? code).toString();
    return Farm(
      id: id,
      code: code,
      name: name,
      address: json['address']?.toString(),
      status: json['status']?.toString(),
    );
  }
}

class Zone {
  const Zone({
    required this.id,
    required this.farmId,
    required this.code,
    required this.name,
  });

  final String id;
  final String farmId;
  final String code;
  final String name;

  factory Zone.fromJson(Map<String, dynamic> json) {
    final id = (json['zone_id'] ?? json['id'] ?? '').toString();
    final code = (json['zone_code'] ?? json['code'] ?? '').toString();
    final name = (json['name'] ?? json['zone_name'] ?? code).toString();
    return Zone(
      id: id,
      farmId: (json['farm_id'] ?? json['farmId'] ?? '').toString(),
      code: code,
      name: name,
    );
  }
}

class CameraDevice {
  const CameraDevice({
    required this.id,
    required this.code,
    required this.name,
    required this.farmId,
    this.deviceId,
    this.zoneId,
    this.zoneName,
  });

  /// Canonical AI camera identifier (`node_id`, e.g. `CAM-01`).
  final String id;
  final String? deviceId;
  final String code;
  final String name;
  final String farmId;
  final String? zoneId;
  final String? zoneName;

  String get displayLabel => '$code · $name';

  factory CameraDevice.fromJson(Map<String, dynamic> json) {
    final id = (json['node_id'] ??
            json['code'] ??
            json['camera_id'] ??
            json['cameraId'] ??
            json['id'] ??
            json['device_id'] ??
            '')
        .toString();
    final code = (json['node_id'] ?? json['code'] ?? json['device_code'] ?? id)
        .toString();
    final name =
        (json['name'] ?? json['device_name'] ?? json['camera_name'] ?? code)
            .toString();
    return CameraDevice(
      id: id,
      deviceId: (json['device_id'] ?? json['id'])?.toString(),
      code: code,
      name: name,
      farmId: (json['farm_id'] ?? json['farmId'] ?? '').toString(),
      zoneId: (json['zone_id'] ?? json['zoneId'])?.toString(),
      zoneName: (json['zone_name'] ?? json['zoneName'])?.toString(),
    );
  }
}

enum AiSessionState {
  idle,
  loading,
  active,
  none,
  forbidden,
  unavailable,
  error,
}

class AiStatus {
  const AiStatus({
    required this.cameraId,
    required this.status,
    required this.sourceConnected,
    required this.inferenceStatus,
    required this.fps,
    required this.width,
    required this.height,
    required this.modelVersion,
    required this.trackerType,
    required this.processedFrames,
    this.farmId,
    this.zoneId,
    this.lastFrameAt,
    this.updatedAt,
    this.errorCode,
    this.errorMessage,
    this.sourceMode,
    this.sessionEnded,
  });

  final String cameraId;
  final String? farmId;
  final String? zoneId;
  final String status; // STARTING | ONLINE | DEGRADED | OFFLINE | ERROR
  final bool sourceConnected;
  final String inferenceStatus;
  final double fps;
  final int width;
  final int height;
  final String modelVersion;
  final String trackerType;
  final int processedFrames;
  final DateTime? lastFrameAt;
  final DateTime? updatedAt;
  final String? errorCode;
  final String? errorMessage;
  final String? sourceMode; // SAMPLE_15S | DEMO_VIDEO | UPLOADED_VIDEO | LOCAL_CAMERA | LAN_CAMERA
  final String? sessionEnded;

  factory AiStatus.fromJson(Map<String, dynamic> json) {
    return AiStatus(
      cameraId: (json['cameraId'] ?? json['camera_id'] ?? '').toString(),
      farmId: (json['farmId'] ?? json['farm_id'])?.toString(),
      zoneId: (json['zoneId'] ?? json['zone_id'])?.toString(),
      status: (json['status'] ?? 'OFFLINE').toString().toUpperCase(),
      sourceConnected: json['sourceConnected'] == true,
      inferenceStatus: (json['inferenceStatus'] ?? 'STOPPED').toString(),
      fps: _toDouble(json['fps']),
      width: _toInt(json['width'], fallback: 640),
      height: _toInt(json['height'], fallback: 480),
      modelVersion: (json['modelVersion'] ?? '--').toString(),
      trackerType: (json['trackerType'] ?? '--').toString(),
      processedFrames: _toInt(json['processedFrames']),
      lastFrameAt: _parseDate(json['lastFrameAt']),
      updatedAt: _parseDate(json['updatedAt']),
      errorCode: json['errorCode']?.toString(),
      errorMessage: json['errorMessage']?.toString(),
      sourceMode: json['sourceMode']?.toString(),
      sessionEnded: json['sessionEnded']?.toString(),
    );
  }
}

class BirdCounts {
  const BirdCounts({
    required this.cameraId,
    required this.entryCount,
    required this.exitCount,
    required this.netChange,
    this.frameId,
    this.recordedAt,
  });

  final String cameraId;
  final int? frameId;
  final DateTime? recordedAt;
  final int entryCount;
  final int exitCount;
  final int netChange;

  int? get returnRatePercent =>
      exitCount > 0 ? ((entryCount / exitCount) * 100).round() : null;

  factory BirdCounts.fromJson(Map<String, dynamic> json) {
    return BirdCounts(
      cameraId: (json['cameraId'] ?? json['camera_id'] ?? '').toString(),
      frameId: json['frameId'] == null ? null : _toInt(json['frameId']),
      recordedAt: _parseDate(json['recordedAt']),
      entryCount: _toInt(json['entryCount']),
      exitCount: _toInt(json['exitCount']),
      netChange: _toInt(json['netChange']),
    );
  }
}

class BoundingBox {
  const BoundingBox({
    required this.x1,
    required this.y1,
    required this.x2,
    required this.y2,
  });

  final double x1;
  final double y1;
  final double x2;
  final double y2;

  factory BoundingBox.fromJson(Map<String, dynamic> json) {
    final x1 = _toDouble(json['x1'] ?? json['xMin'] ?? json['left']);
    final y1 = _toDouble(json['y1'] ?? json['yMin'] ?? json['top']);
    final rawX2 = json['x2'] ?? json['xMax'];
    final rawY2 = json['y2'] ?? json['yMax'];
    final x2 = rawX2 != null
        ? _toDouble(rawX2)
        : (json['left'] != null && json['width'] != null)
            ? x1 + _toDouble(json['width'])
            : x1;
    final y2 = rawY2 != null
        ? _toDouble(rawY2)
        : (json['top'] != null && json['height'] != null)
            ? y1 + _toDouble(json['height'])
            : y1;
    return BoundingBox(x1: x1, y1: y1, x2: x2, y2: y2);
  }
}

class DetectionItem {
  const DetectionItem({
    required this.objectClass,
    required this.confidence,
    required this.bbox,
    this.trackId,
  });

  final String objectClass;
  final double confidence;
  final BoundingBox bbox;
  final int? trackId;

  bool get isSwiftlet => objectClass.toLowerCase() == 'swiftlet';
  bool get isPredator {
    final c = objectClass.toLowerCase();
    return c == 'rat' || c == 'snake';
  }

  /// Matches `LiveCameraCard.jsx`: predator tracks offset by 10000.
  int? get displayTrackId =>
      trackId == null ? null : (trackId! >= 10000 ? trackId! - 10000 : trackId!);

  String get classLabel => aiClassLabel(objectClass);

  factory DetectionItem.fromJson(Map<String, dynamic> json) {
    final bboxMap = json['bbox'] is Map<String, dynamic>
        ? json['bbox'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return DetectionItem(
      objectClass: (json['class'] ?? json['cls'] ?? 'unknown').toString(),
      confidence: _toDouble(json['confidence']),
      bbox: BoundingBox.fromJson(bboxMap),
      trackId: json['trackId'] == null ? null : _toInt(json['trackId']),
    );
  }
}

class DetectionFrame {
  const DetectionFrame({
    required this.cameraId,
    required this.frameWidth,
    required this.frameHeight,
    required this.detections,
    this.frameId,
    this.capturedAt,
  });

  final String cameraId;
  final int? frameId;
  final DateTime? capturedAt;
  final int frameWidth;
  final int frameHeight;
  final List<DetectionItem> detections;

  factory DetectionFrame.fromJson(Map<String, dynamic> json) {
    final frameMap = json['frame'] is Map<String, dynamic>
        ? json['frame'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final rawList = json['detections'];
    final items = rawList is List
        ? rawList
            .whereType<Map<String, dynamic>>()
            .map(DetectionItem.fromJson)
            .toList()
        : const <DetectionItem>[];
    return DetectionFrame(
      cameraId: (json['cameraId'] ?? json['camera_id'] ?? '').toString(),
      frameId: json['frameId'] == null ? null : _toInt(json['frameId']),
      capturedAt: _parseDate(json['capturedAt']),
      frameWidth: _toInt(frameMap['width'], fallback: 640),
      frameHeight: _toInt(frameMap['height'], fallback: 480),
      detections: items,
    );
  }
}

class PredatorAlert {
  const PredatorAlert({
    required this.predatorClass,
    required this.title,
    required this.confidencePercent,
    this.frameId,
    this.capturedAt,
  });

  final String predatorClass;
  final String title;
  final int confidencePercent;
  final int? frameId;
  final DateTime? capturedAt;
}

class AiEvent {
  const AiEvent({
    required this.eventId,
    required this.eventType,
    required this.cameraId,
    required this.objectClass,
    this.farmId,
    this.zoneId,
    this.frameId,
    this.detectedAt,
    this.confidence,
    this.sourceMode,
  });

  final String eventId;
  final String eventType;
  final String cameraId;
  final String? farmId;
  final String? zoneId;
  final int? frameId;
  final DateTime? detectedAt;
  final String objectClass;
  final double? confidence;
  final String? sourceMode;

  String get title => 'Phát hiện ${aiClassLabel(objectClass)}';
  int? get confidencePercent =>
      confidence == null ? null : (confidence! * 100).round();

  factory AiEvent.fromJson(Map<String, dynamic> json) {
    return AiEvent(
      eventId: (json['eventId'] ?? json['id'] ?? '').toString(),
      eventType: (json['eventType'] ?? 'PREDATOR_DETECTED').toString(),
      cameraId: (json['cameraId'] ?? json['camera_id'] ?? '').toString(),
      farmId: (json['farmId'] ?? json['farm_id'])?.toString(),
      zoneId: (json['zoneId'] ?? json['zone_id'])?.toString(),
      frameId: json['frameId'] == null ? null : _toInt(json['frameId']),
      detectedAt: _parseDate(json['detectedAt']),
      objectClass: (json['class'] ?? json['cls'] ?? 'thiên địch').toString(),
      confidence:
          json['confidence'] == null ? null : _toDouble(json['confidence']),
      sourceMode: json['sourceMode']?.toString(),
    );
  }
}

enum AiEventsLoadState {
  idle,
  loading,
  ok,
  empty,
  forbidden,
  unavailable,
  error,
}

enum VideoUploadState {
  idle,
  uploading,
  processing,
  cancelled,
  error,
}

class VideoUploadStatus {
  const VideoUploadStatus({
    this.state = VideoUploadState.idle,
    this.fileName,
    this.sizeMb,
    this.error,
  });

  final VideoUploadState state;
  final String? fileName;
  final double? sizeMb;
  final String? error;

  static const idle = VideoUploadStatus();
}

class AiSourceMeta {
  const AiSourceMeta({
    required this.code,
    required this.label,
    required this.shortLabel,
    required this.note,
  });

  final String code;
  final String label;
  final String shortLabel;
  final String note;

  static const sample15s = AiSourceMeta(
    code: 'SAMPLE_15S',
    label: 'SAMPLE_15S',
    shortLabel: 'Video mẫu 15s (Chim & Thiên địch)',
    note:
        'Video mẫu 15s tích hợp sẵn (hồng ngoại nhà yến) — chạy suy luận YOLO26n V2 + ByteTrack thời gian thực. Sự kiện/số đếm demo không gửi FCM thật và không ghi vào thống kê sản xuất.',
  );

  static const demoVideo = AiSourceMeta(
    code: 'DEMO_VIDEO',
    label: 'DEMO_VIDEO',
    shortLabel: 'Video kiểm thử tổng hợp',
    note:
        'Video kiểm thử hình học tổng hợp (synthetic) — chỉ để kiểm tra hệ thống, không phải video chim yến thật.',
  );

  static const uploadedVideo = AiSourceMeta(
    code: 'UPLOADED_VIDEO',
    label: 'UPLOADED_VIDEO',
    shortLabel: 'Video từ máy',
    note:
        'Video người dùng tải lên, được AI xử lý một lượt bằng model best.pt; file tạm bị xóa khi phiên kết thúc.',
  );

  static const localCamera = AiSourceMeta(
    code: 'LOCAL_CAMERA',
    label: 'LOCAL_CAMERA',
    shortLabel: 'Webcam',
    note: 'Luồng camera cục bộ.',
  );

  static const lanCamera = AiSourceMeta(
    code: 'LAN_CAMERA',
    label: 'LAN_CAMERA',
    shortLabel: 'Camera LAN',
    note: 'Camera qua mạng LAN.',
  );

  static const offline = AiSourceMeta(
    code: 'OFFLINE',
    label: 'OFFLINE',
    shortLabel: 'Chưa có phiên',
    note:
        'Camera chưa có phiên AI. Chọn "Video mẫu 15s", "Video kiểm thử" hoặc tải "Video từ máy (.mp4)".',
  );

  static const unavailable = AiSourceMeta(
    code: 'UNAVAILABLE',
    label: 'UNAVAILABLE',
    shortLabel: 'Không khả dụng',
    note:
        'Không kết nối được AI Service. Không có số liệu nào được hiển thị thay thế.',
  );

  static AiSourceMeta fromCode(String code) {
    return switch (code) {
      'SAMPLE_15S' => sample15s,
      'DEMO_VIDEO' => demoVideo,
      'UPLOADED_VIDEO' => uploadedVideo,
      'LOCAL_CAMERA' => localCamera,
      'LAN_CAMERA' => lanCamera,
      'OFFLINE' => offline,
      _ => unavailable,
    };
  }
}

/// Port of `resolveAiCameraView` from `frontend/src/features/cameras/aiCameraState.js`.
/// Guarantees counts & detections of a stopped/previous session are NEVER exposed.
class ResolvedAiCameraView {
  const ResolvedAiCameraView({
    required this.running,
    required this.completed,
    required this.phase,
    required this.sourceMode,
    required this.source,
    required this.counts,
    required this.detections,
    required this.status,
    required this.runtimeLabel,
    this.error,
  });

  final bool running;
  final bool completed;
  final String phase; // IDLE | RUNNING | COMPLETED | UNAVAILABLE
  final String sourceMode;
  final AiSourceMeta source;
  final BirdCounts? counts;
  final List<DetectionItem> detections;
  final AiStatus? status;
  final String runtimeLabel;
  final String? error;

  static const _runningStatuses = {'STARTING', 'ONLINE', 'DEGRADED'};

  static ResolvedAiCameraView resolve({
    required String? cameraId,
    required AiSessionState sessionState,
    required AiStatus? status,
    required BirdCounts? counts,
    required DetectionFrame? detectionFrame,
    String? pollError,
  }) {
    if (cameraId == null || cameraId.isEmpty) {
      return const ResolvedAiCameraView(
        running: false,
        completed: false,
        phase: 'IDLE',
        sourceMode: 'OFFLINE',
        source: AiSourceMeta.offline,
        counts: null,
        detections: [],
        status: null,
        runtimeLabel: '--',
      );
    }

    final unavailable = sessionState == AiSessionState.unavailable ||
        sessionState == AiSessionState.forbidden;
    final running = sessionState == AiSessionState.active &&
        status != null &&
        _runningStatuses.contains(status.status);
    final completed = !running &&
        sessionState == AiSessionState.active &&
        status?.sourceMode == 'UPLOADED_VIDEO' &&
        status?.sessionEnded == 'COMPLETED';

    final sourceMode = unavailable
        ? 'UNAVAILABLE'
        : (running || completed)
            ? (status?.sourceMode ?? 'LAN_CAMERA')
            : 'OFFLINE';

    final runtimeError = status?.status == 'ERROR'
        ? (status?.errorMessage ?? status?.errorCode ?? 'AI runtime lỗi')
        : null;

    final error = sessionState == AiSessionState.forbidden
        ? 'Không có quyền truy cập camera này.'
        : sessionState == AiSessionState.error
            ? (pollError ?? 'Lỗi khi đọc trạng thái AI.')
            : runtimeError;

    final runtimeLabel = unavailable
        ? 'Không khả dụng'
        : completed
            ? 'Đã xử lý xong video'
            : status != null
                ? aiRuntimeLabel(status.status)
                : 'Chưa chạy';

    return ResolvedAiCameraView(
      running: running,
      completed: completed,
      phase: unavailable
          ? 'UNAVAILABLE'
          : running
              ? 'RUNNING'
              : completed
                  ? 'COMPLETED'
                  : 'IDLE',
      sourceMode: sourceMode,
      source: AiSourceMeta.fromCode(sourceMode),
      counts: (running || completed) &&
              counts != null &&
              counts.cameraId == cameraId
          ? counts
          : null,
      detections: running ? (detectionFrame?.detections ?? const []) : const [],
      status: (running || completed) ? status : null,
      runtimeLabel: runtimeLabel,
      error: error,
    );
  }
}

String aiClassLabel(String rawClass) {
  return switch (rawClass.toLowerCase()) {
    'swiftlet' => 'Chim yến',
    'rat' => 'Chuột',
    'snake' => 'Rắn',
    _ => rawClass,
  };
}

String aiRuntimeLabel(String status) {
  return switch (status.toUpperCase()) {
    'STARTING' => 'Đang khởi động',
    'ONLINE' => 'Đang xử lý',
    'DEGRADED' => 'Suy giảm',
    'OFFLINE' => 'Đã dừng',
    'ERROR' => 'Lỗi',
    _ => status,
  };
}

String formatRelativeTimeVi(DateTime? timestamp) {
  if (timestamp == null) return '--';
  final diff = DateTime.now().difference(timestamp.toLocal());
  if (diff.inSeconds < 5) return 'Vừa xong';
  if (diff.inSeconds < 60) return '${diff.inSeconds} giây trước';
  if (diff.inMinutes < 60) return '${diff.inMinutes} phút trước';
  if (diff.inHours < 24) return '${diff.inHours} giờ trước';
  return '${diff.inDays} ngày trước';
}

double _toDouble(dynamic value, {double fallback = 0}) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value) ?? fallback;
  return fallback;
}

int _toInt(dynamic value, {int fallback = 0}) {
  if (value is int) return value;
  if (value is num) return value.round();
  if (value is String) return int.tryParse(value) ?? fallback;
  return fallback;
}

DateTime? _parseDate(dynamic value) {
  if (value is String && value.isNotEmpty) {
    return DateTime.tryParse(value);
  }
  return null;
}
