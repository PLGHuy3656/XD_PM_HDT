class AuthUser {
  const AuthUser({
    required this.id,
    required this.email,
    required this.fullName,
    required this.status,
    required this.roles,
    this.phone,
  });

  final String id;
  final String email;
  final String fullName;
  final String? phone;
  final String status;
  final List<String> roles;

  bool get isFarmOwner => roles.contains('FARM_OWNER');

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final rawRoles = json['roles'];
    final rolesList = rawRoles is List
        ? rawRoles.map((e) => e.toString().toUpperCase()).toList()
        : const <String>[];
    return AuthUser(
      id: (json['id'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      fullName: (json['full_name'] ?? json['fullName'] ?? '').toString(),
      phone: json['phone']?.toString(),
      status: (json['status'] ?? 'ACTIVE').toString(),
      roles: rolesList,
    );
  }
}

class LoginResult {
  const LoginResult({
    required this.accessToken,
    required this.user,
  });

  final String accessToken;
  final AuthUser user;

  factory LoginResult.fromJson(Map<String, dynamic> json) {
    final token = (json['access_token'] ?? json['accessToken'] ?? '').toString();
    final userMap = json['user'] is Map<String, dynamic>
        ? json['user'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return LoginResult(
      accessToken: token,
      user: AuthUser.fromJson(userMap),
    );
  }
}
