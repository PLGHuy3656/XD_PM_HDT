import 'package:flutter/foundation.dart';

import '../../../core/network/api_client.dart';
import '../models/auth_user.dart';
import '../repositories/auth_repository.dart';

class AuthViewModel extends ChangeNotifier {
  AuthViewModel({
    required this.apiClient,
    required this.authRepository,
  });

  final ApiClient apiClient;
  final IAuthRepository authRepository;

  AuthUser? _user;
  bool _loading = false;
  String? _errorMessage;

  AuthUser? get user => _user;
  bool get isAuthenticated => _user != null && (apiClient.authToken?.isNotEmpty ?? false);
  bool get loading => _loading;
  String? get errorMessage => _errorMessage;
  String get apiBaseUrl => apiClient.baseUrl;

  void updateBaseUrl(String nextBaseUrl) {
    final trimmed = nextBaseUrl.trim();
    if (trimmed.isEmpty) return;
    apiClient.setBaseUrl(trimmed);
    notifyListeners();
  }

  Future<bool> login({
    required String email,
    required String password,
  }) async {
    _loading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final result = await authRepository.login(
        email: email,
        password: password,
      );
      if (result.accessToken.isEmpty) {
        _errorMessage = 'Máy chủ không trả về JWT token.';
        apiClient.setAuthToken(null);
        return false;
      }
      // Verify session via GET /api/auth/me to confirm valid Bearer token
      final verifiedUser = await authRepository.fetchMe();
      _user = verifiedUser;
      return true;
    } on ApiError catch (e) {
      apiClient.setAuthToken(null);
      _user = null;
      _errorMessage = e.message;
      return false;
    } catch (e) {
      apiClient.setAuthToken(null);
      _user = null;
      _errorMessage = 'Đăng nhập thất bại: $e';
      return false;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  void handleUnauthorized() {
    if (_user == null && apiClient.authToken == null) return;
    apiClient.setAuthToken(null);
    _user = null;
    _errorMessage = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';
    notifyListeners();
  }

  void logout() {
    apiClient.setAuthToken(null);
    _user = null;
    _errorMessage = null;
    notifyListeners();
  }
}
