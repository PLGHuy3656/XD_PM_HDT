import 'dart:typed_data';

import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../models/swiftlets_models.dart';

/// Repository contract for `/owner/swiftlets` mobile feature.
abstract interface class ISwiftletsRepository {
  Future<List<Farm>> getFarms();
  Future<List<Zone>> getFarmZones(String farmId);
  Future<List<CameraDevice>> getCameras({required String farmId});

  Future<AiStatus> getCameraStatus(String cameraId);
  Future<BirdCounts> getLatestBirdCounts(String cameraId);
  Future<DetectionFrame> getLatestDetections(String cameraId);
  Future<Uint8List?> getCameraFrameJpeg(String cameraId);

  Future<void> startSession(String cameraId, String mode);
  Future<void> stopSession(String cameraId);
  Future<void> setCameraFilter(String cameraId, bool strict);
  Future<void> uploadVideo(String cameraId, Uint8List mp4Bytes);

  Future<List<AiEvent>> getFarmAiEvents(String farmId, {int limit = 20});
}

/// Real Gateway implementation using only verified endpoints from `frontend/src/api/endpoints.js`.
class ApiSwiftletsRepository implements ISwiftletsRepository {
  ApiSwiftletsRepository(this._client);

  final ApiClient _client;

  List<Map<String, dynamic>> _extractList(dynamic raw) {
    if (raw is List) {
      return raw.whereType<Map<String, dynamic>>().toList();
    }
    if (raw is Map<String, dynamic>) {
      final nested = raw['items'] ?? raw['data'];
      if (nested is List) {
        return nested.whereType<Map<String, dynamic>>().toList();
      }
    }
    return const [];
  }

  @override
  Future<List<Farm>> getFarms() async {
    final data = await _client.getJson('/api/farms');
    return _extractList(data).map(Farm.fromJson).toList();
  }

  @override
  Future<List<Zone>> getFarmZones(String farmId) async {
    final data = await _client.getJson('/api/farms/$farmId/zones');
    return _extractList(data).map(Zone.fromJson).toList();
  }

  /// Follows `frontend/src/features/cameras/hooks/useCameras.js`:
  /// Queries farm-scoped devices filtered to `CAMERA` (works for FARM_OWNER),
  /// with fallback to `/api/v1/ai/cameras` if needed.
  @override
  Future<List<CameraDevice>> getCameras({required String farmId}) async {
    try {
      final data = await _client.getJson(
        '/api/devices',
        queryParams: {'farm_id': farmId},
      );
      return _extractList(data)
          .where(
            (d) =>
                (d['device_type'] ?? d['type'] ?? '')
                    .toString()
                    .toUpperCase() ==
                'CAMERA',
          )
          .map(CameraDevice.fromJson)
          .toList();
    } on ApiError catch (e) {
      if (e.isForbidden || e.isNotFound) {
        final fallback = await _client.getJson('/api/v1/ai/cameras');
        return _extractList(fallback)
            .map(CameraDevice.fromJson)
            .where((c) => c.farmId.isEmpty || c.farmId == farmId)
            .toList();
      }
      rethrow;
    }
  }

  @override
  Future<AiStatus> getCameraStatus(String cameraId) async {
    final data = await _client.getJson('/api/v1/ai/cameras/$cameraId/status');
    if (data is! Map<String, dynamic>) {
      throw ApiError(
        message: 'Dữ liệu trạng thái AI không hợp lệ.',
        statusCode: 500,
        code: 'INVALID_RESPONSE',
        endpoint: '/api/v1/ai/cameras/$cameraId/status',
      );
    }
    return AiStatus.fromJson(data);
  }

  @override
  Future<BirdCounts> getLatestBirdCounts(String cameraId) async {
    final data =
        await _client.getJson('/api/v1/ai/cameras/$cameraId/counts/latest');
    if (data is! Map<String, dynamic>) {
      throw ApiError(
        message: 'Dữ liệu đếm chim không hợp lệ.',
        statusCode: 500,
        code: 'INVALID_RESPONSE',
        endpoint: '/api/v1/ai/cameras/$cameraId/counts/latest',
      );
    }
    return BirdCounts.fromJson(data);
  }

  @override
  Future<DetectionFrame> getLatestDetections(String cameraId) async {
    final data =
        await _client.getJson('/api/v1/ai/cameras/$cameraId/detections/latest');
    if (data is! Map<String, dynamic>) {
      throw ApiError(
        message: 'Dữ liệu nhận diện không hợp lệ.',
        statusCode: 500,
        code: 'INVALID_RESPONSE',
        endpoint: '/api/v1/ai/cameras/$cameraId/detections/latest',
      );
    }
    return DetectionFrame.fromJson(data);
  }

  @override
  Future<Uint8List?> getCameraFrameJpeg(String cameraId) {
    return _client.getBytes(
      '/api/v1/ai/cameras/$cameraId/frame.jpg',
      timeout: AppConfig.frameTimeout,
    );
  }

  @override
  Future<void> startSession(String cameraId, String mode) async {
    await _client.postJson(
      '/api/v1/ai/cameras/$cameraId/session',
      body: {'mode': mode},
    );
  }

  @override
  Future<void> stopSession(String cameraId) async {
    await _client.postJson(
      '/api/v1/ai/cameras/$cameraId/session/stop',
      body: const <String, dynamic>{},
    );
  }

  @override
  Future<void> setCameraFilter(String cameraId, bool strict) async {
    await _client.postJson(
      '/api/v1/ai/cameras/$cameraId/filter',
      body: {'strict': strict},
    );
  }

  @override
  Future<void> uploadVideo(String cameraId, Uint8List mp4Bytes) async {
    await _client.postBinary(
      '/api/v1/ai/cameras/$cameraId/video',
      bytes: mp4Bytes,
      contentType: 'video/mp4',
      timeout: AppConfig.uploadTimeout,
    );
  }

  @override
  Future<List<AiEvent>> getFarmAiEvents(
    String farmId, {
    int limit = 20,
  }) async {
    final data = await _client.getJson(
      '/api/v1/ai/farms/$farmId/events',
      queryParams: {'limit': limit.toString()},
    );
    return _extractList(data).map(AiEvent.fromJson).toList();
  }
}
