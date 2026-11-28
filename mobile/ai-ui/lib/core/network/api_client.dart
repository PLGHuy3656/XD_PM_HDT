import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../config/app_config.dart';

/// Normalized HTTP / network error matching `frontend/src/api/client.js`.
class ApiError implements Exception {
  const ApiError({
    required this.message,
    required this.statusCode,
    required this.code,
    this.endpoint,
    this.details,
  });

  final String message;
  final int statusCode;
  final String code;
  final String? endpoint;
  final dynamic details;

  bool get isNotFound => statusCode == 404;
  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;

  /// 0 (network), 408/TIMEOUT, 502, 503, 504 -> upstream unavailable.
  bool get isUnavailable =>
      statusCode == 0 ||
      statusCode == 408 ||
      statusCode == 502 ||
      statusCode == 503 ||
      statusCode == 504 ||
      code == 'TIMEOUT' ||
      code == 'NETWORK_ERROR';

  @override
  String toString() => 'ApiError($statusCode, $code, $message)';
}

/// Central HTTP API Client with Bearer JWT injection (never query-string JWT),
/// timeout handling, and strict ApiError normalization.
class ApiClient {
  ApiClient({
    required String baseUrl,
    http.Client? httpClient,
    VoidCallback? onUnauthorized,
  }) : _baseUrl = AppConfig.normalizeBaseUrl(baseUrl),
       _http = httpClient ?? http.Client(),
       onUnauthorizedCallback = onUnauthorized;

  String _baseUrl;
  String? _authToken;
  final http.Client _http;
  final VoidCallback? onUnauthorizedCallback;
  bool _handlingUnauthorized = false;

  String get baseUrl => _baseUrl;
  String? get authToken => _authToken;

  void setBaseUrl(String nextBaseUrl) {
    _baseUrl = AppConfig.normalizeBaseUrl(nextBaseUrl);
  }

  void setAuthToken(String? token) {
    _authToken = token;
  }

  Uri _buildUri(String endpoint, [Map<String, String>? queryParams]) {
    final normalizedPath = endpoint.startsWith('/') ? endpoint : '/$endpoint';
    final uri = Uri.parse('$_baseUrl$normalizedPath');
    if (queryParams == null || queryParams.isEmpty) return uri;
    return uri.replace(
      queryParameters: {
        ...uri.queryParameters,
        ...queryParams,
      },
    );
  }

  Map<String, String> _buildHeaders({
    bool skipAuth = false,
    String? contentType,
    Map<String, String>? extra,
  }) {
    final headers = <String, String>{
      'Accept': 'application/json',
    };
    if (contentType != null) {
      headers['Content-Type'] = contentType;
    }
    if (!skipAuth && _authToken != null && _authToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_authToken';
    }
    if (extra != null) {
      headers.addAll(extra);
    }
    return headers;
  }

  bool _shouldTriggerUnauthorized(String endpoint, bool skipAuth) {
    if (skipAuth) return false;
    final clean = endpoint.split('?').first.replaceAll(RegExp(r'/+$'), '');
    return !clean.endsWith('/auth/login') && !clean.endsWith('/auth/logout');
  }

  ApiError _buildHttpError(
    http.Response response,
    String endpoint,
    bool skipAuth,
  ) {
    dynamic parsed;
    String? detail;
    final contentType = response.headers['content-type'] ?? '';
    if (contentType.contains('application/json') && response.body.isNotEmpty) {
      try {
        parsed = jsonDecode(utf8.decode(response.bodyBytes));
        if (parsed is Map<String, dynamic>) {
          final rawDetail = parsed['detail'];
          if (rawDetail is String) {
            detail = rawDetail;
          } else if (rawDetail is Map<String, dynamic> &&
              rawDetail['message'] is String) {
            detail = rawDetail['message'] as String;
          } else if (parsed['message'] is String) {
            detail = parsed['message'] as String;
          }
        }
      } catch (_) {
        parsed = response.body;
      }
    }

    final status = response.statusCode;
    final code = switch (status) {
      401 => 'UNAUTHORIZED',
      403 => 'FORBIDDEN',
      404 => 'NOT_FOUND',
      >= 500 => 'SERVER_ERROR',
      _ => 'CLIENT_ERROR',
    };

    if (status == 401 &&
        onUnauthorizedCallback != null &&
        !_handlingUnauthorized &&
        _shouldTriggerUnauthorized(endpoint, skipAuth)) {
      _handlingUnauthorized = true;
      try {
        onUnauthorizedCallback!();
      } finally {
        _handlingUnauthorized = false;
      }
    }

    return ApiError(
      message: detail ?? 'HTTP $status: Yêu cầu thất bại',
      statusCode: status,
      code: code,
      endpoint: endpoint,
      details: parsed,
    );
  }

  ApiError _normalizeException(Object error, String endpoint) {
    if (error is ApiError) return error;
    if (error is TimeoutException) {
      return ApiError(
        message: 'Hết thời gian chờ phản hồi từ máy chủ.',
        statusCode: 408,
        code: 'TIMEOUT',
        endpoint: endpoint,
      );
    }
    return ApiError(
      message: 'Không kết nối được tới máy chủ Gateway ($_baseUrl).',
      statusCode: 0,
      code: 'NETWORK_ERROR',
      endpoint: endpoint,
      details: error.toString(),
    );
  }

  Future<dynamic> getJson(
    String endpoint, {
    Map<String, String>? queryParams,
    Duration timeout = AppConfig.defaultTimeout,
    bool skipAuth = false,
  }) async {
    final uri = _buildUri(endpoint, queryParams);
    try {
      final response = await _http
          .get(uri, headers: _buildHeaders(skipAuth: skipAuth))
          .timeout(timeout);
      if (response.statusCode == 204) return null;
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw _buildHttpError(response, endpoint, skipAuth);
      }
      if (response.bodyBytes.isEmpty) return null;
      return jsonDecode(utf8.decode(response.bodyBytes));
    } catch (e) {
      throw _normalizeException(e, endpoint);
    }
  }

  Future<dynamic> postJson(
    String endpoint, {
    Object? body,
    Duration timeout = AppConfig.defaultTimeout,
    bool skipAuth = false,
  }) async {
    final uri = _buildUri(endpoint);
    try {
      final response = await _http
          .post(
            uri,
            headers: _buildHeaders(
              skipAuth: skipAuth,
              contentType: 'application/json',
            ),
            body: body == null ? null : jsonEncode(body),
          )
          .timeout(timeout);
      if (response.statusCode == 204) return null;
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw _buildHttpError(response, endpoint, skipAuth);
      }
      if (response.bodyBytes.isEmpty) return null;
      final contentType = response.headers['content-type'] ?? '';
      if (contentType.contains('application/json')) {
        return jsonDecode(utf8.decode(response.bodyBytes));
      }
      return utf8.decode(response.bodyBytes);
    } catch (e) {
      throw _normalizeException(e, endpoint);
    }
  }

  /// Fetches binary payload (e.g. `/frame.jpg`) with Authorization: Bearer header.
  Future<Uint8List?> getBytes(
    String endpoint, {
    Duration timeout = AppConfig.frameTimeout,
  }) async {
    final uri = _buildUri(endpoint);
    try {
      final response = await _http
          .get(
            uri,
            headers: _buildHeaders(
              extra: const {
                'Accept': 'image/jpeg, */*',
                'Cache-Control': 'no-store',
              },
            ),
          )
          .timeout(timeout);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw _buildHttpError(response, endpoint, false);
      }
      if (response.bodyBytes.isEmpty) return null;
      return response.bodyBytes;
    } catch (e) {
      throw _normalizeException(e, endpoint);
    }
  }

  /// Uploads raw binary (e.g. `video/mp4`) with Authorization: Bearer header.
  Future<dynamic> postBinary(
    String endpoint, {
    required Uint8List bytes,
    required String contentType,
    Duration timeout = AppConfig.uploadTimeout,
  }) async {
    final uri = _buildUri(endpoint);
    try {
      final response = await _http
          .post(
            uri,
            headers: _buildHeaders(contentType: contentType),
            body: bytes,
          )
          .timeout(timeout);
      if (response.statusCode == 204) return null;
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw _buildHttpError(response, endpoint, false);
      }
      if (response.bodyBytes.isEmpty) return null;
      final respType = response.headers['content-type'] ?? '';
      if (respType.contains('application/json')) {
        return jsonDecode(utf8.decode(response.bodyBytes));
      }
      return utf8.decode(response.bodyBytes);
    } catch (e) {
      throw _normalizeException(e, endpoint);
    }
  }

  void dispose() {
    _http.close();
  }
}
