import '../../../core/network/api_client.dart';
import '../models/auth_user.dart';

abstract interface class IAuthRepository {
  Future<LoginResult> login({
    required String email,
    required String password,
  });

  Future<AuthUser> fetchMe();
}

class ApiAuthRepository implements IAuthRepository {
  ApiAuthRepository(this._client);

  final ApiClient _client;

  @override
  Future<LoginResult> login({
    required String email,
    required String password,
  }) async {
    final data = await _client.postJson(
      '/api/auth/login',
      body: {
        'email': email.trim(),
        'password': password,
      },
      skipAuth: true,
    );
    if (data is! Map<String, dynamic>) {
      throw const ApiError(
        message: 'Phản hồi đăng nhập không hợp lệ.',
        statusCode: 500,
        code: 'INVALID_RESPONSE',
        endpoint: '/api/auth/login',
      );
    }
    final result = LoginResult.fromJson(data);
    _client.setAuthToken(result.accessToken);
    return result;
  }

  @override
  Future<AuthUser> fetchMe() async {
    final data = await _client.getJson('/api/auth/me');
    if (data is! Map<String, dynamic>) {
      throw const ApiError(
        message: 'Không đọc được thông tin tài khoản.',
        statusCode: 500,
        code: 'INVALID_RESPONSE',
        endpoint: '/api/auth/me',
      );
    }
    return AuthUser.fromJson(data);
  }
}
