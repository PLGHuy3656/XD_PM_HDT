import 'package:flutter/material.dart';

import 'core/config/app_config.dart';
import 'core/network/api_client.dart';
import 'core/theme/app_theme.dart';
import 'features/auth/repositories/auth_repository.dart';
import 'features/auth/viewmodels/auth_viewmodel.dart';
import 'features/swiftlets/repositories/swiftlets_repository.dart';
import 'features/swiftlets/services/speaker_controller.dart';
import 'features/swiftlets/viewmodels/swiftlets_viewmodel.dart';
import 'features/swiftlets/views/swiftlets_screen.dart';

void main() {
  runApp(const SwiftletCareMobileApp());
}

class SwiftletCareMobileApp extends StatefulWidget {
  const SwiftletCareMobileApp({super.key});

  @override
  State<SwiftletCareMobileApp> createState() => _SwiftletCareMobileAppState();
}

class _SwiftletCareMobileAppState extends State<SwiftletCareMobileApp> {
  late final ApiClient _apiClient;
  late final AuthViewModel _authViewModel;
  late final SwiftletsViewModel _swiftletsViewModel;
  late final LocalSpeakerController _speakerController;
  bool _wasAuthenticated = false;

  @override
  void initState() {
    super.initState();
    _apiClient = ApiClient(
      baseUrl: AppConfig.defaultApiBaseUrl,
      onUnauthorized: () => _authViewModel.handleUnauthorized(),
    );
    _authViewModel = AuthViewModel(
      apiClient: _apiClient,
      authRepository: ApiAuthRepository(_apiClient),
    );
    _swiftletsViewModel = SwiftletsViewModel(
      repository: ApiSwiftletsRepository(_apiClient),
    );
    _speakerController = LocalSpeakerController();
    _authViewModel.addListener(_onAuthChanged);
  }

  void _onAuthChanged() {
    final nowAuth = _authViewModel.isAuthenticated;
    if (nowAuth && !_wasAuthenticated) {
      _swiftletsViewModel.initialize();
    } else if (!nowAuth && _wasAuthenticated) {
      _speakerController.stopAll();
      _swiftletsViewModel.resetForLoggedOut();
    }
    _wasAuthenticated = nowAuth;
  }

  @override
  void dispose() {
    _authViewModel.removeListener(_onAuthChanged);
    _swiftletsViewModel.dispose();
    _speakerController.dispose();
    _authViewModel.dispose();
    _apiClient.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SwiftletCare Mobile',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      builder: (context, child) {
        // On wide web/desktop preview screens (>500px), frame cleanly as 390x844 mobile viewport.
        return LayoutBuilder(
          builder: (context, constraints) {
            if (constraints.maxWidth > 500 && child != null) {
              return Container(
                color: AppColors.navy950,
                alignment: Alignment.center,
                child: Container(
                  width: 390,
                  height: constraints.maxHeight.clamp(600.0, 844.0),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(24),
                    boxShadow: const [
                      BoxShadow(
                        color: Colors.black38,
                        blurRadius: 32,
                        offset: Offset(0, 12),
                      ),
                    ],
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: child,
                ),
              );
            }
            return child ?? const SizedBox.shrink();
          },
        );
      },
      home: SwiftletsScreen(
        authViewModel: _authViewModel,
        viewModel: _swiftletsViewModel,
        speakerController: _speakerController,
      ),
    );
  }
}
