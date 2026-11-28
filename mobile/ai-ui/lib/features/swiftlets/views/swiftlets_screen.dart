import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../auth/viewmodels/auth_viewmodel.dart';
import '../../auth/views/account_auth_sheet.dart';
import '../services/speaker_controller.dart';
import '../viewmodels/swiftlets_viewmodel.dart';
import 'widgets/ai_notifications_sheet.dart';
import 'widgets/audio_panel.dart';
import 'widgets/bird_stats_row.dart';
import 'widgets/live_camera_panel.dart';

class SwiftletsScreen extends StatefulWidget {
  const SwiftletsScreen({
    super.key,
    required this.authViewModel,
    required this.viewModel,
    required this.speakerController,
  });

  final AuthViewModel authViewModel;
  final SwiftletsViewModel viewModel;
  final ISpeakerController speakerController;

  @override
  State<SwiftletsScreen> createState() => _SwiftletsScreenState();
}

class _SwiftletsScreenState extends State<SwiftletsScreen> {
  @override
  void initState() {
    super.initState();
    if (widget.authViewModel.isAuthenticated) {
      widget.viewModel.initialize();
    }
  }

  @override
  void dispose() {
    widget.speakerController.stopAll();
    super.dispose();
  }

  void _openAccountSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AccountAuthSheet(viewModel: widget.authViewModel),
    );
  }

  void _openNotificationsSheet() {
    widget.viewModel.markNotificationsRead();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AiNotificationsSheet(
        viewModel: widget.viewModel,
        isAuthenticated: widget.authViewModel.isAuthenticated,
        onRequestLogin: _openAccountSheet,
      ),
    );
  }

  String _initials(String raw) {
    final parts = raw.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    if (parts.isEmpty) return 'U';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return (parts.first.substring(0, 1) + parts.last.substring(0, 1)).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([widget.authViewModel, widget.viewModel]),
      builder: (context, _) {
        final auth = widget.authViewModel;
        final vm = widget.viewModel;
        final isLoggedIn = auth.isAuthenticated;
        final online = isLoggedIn && vm.isHeaderStatusOnline;
        final selectedCam = vm.selectedCamera;
        final unreadCount = isLoggedIn ? vm.unreadNotificationCount : 0;

        return Scaffold(
          backgroundColor: AppColors.appBg,
          appBar: AppBar(
            toolbarHeight: 60,
            titleSpacing: 12,
            title: Row(
              children: [
                // Bird brand logo
                Container(
                  width: 36,
                  height: 36,
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: AppColors.gold50,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: AppColors.gold500.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Image.asset(
                    'assets/images/logo.png',
                    fit: BoxFit.contain,
                    errorBuilder: (_, _, _) => const Icon(
                      Icons.flutter_dash_rounded,
                      color: AppColors.navy900,
                      size: 20,
                    ),
                  ),
                ),
                const SizedBox(width: 9),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        'AI VISION & AUDIO',
                        style: TextStyle(
                          color: AppColors.gold600,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.9,
                        ),
                      ),
                      Text(
                        'Giám sát chim yến',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: AppColors.navy900,
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            actions: [
              // AI Notification Bell with +N predator badge
              Padding(
                padding: const EdgeInsets.only(right: 4),
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    IconButton(
                      key: const Key('ai-notifications-bell'),
                      tooltip: 'Thông báo AI & Thiên địch',
                      onPressed: _openNotificationsSheet,
                      style: IconButton.styleFrom(
                        backgroundColor: unreadCount > 0
                            ? AppColors.dangerSoft
                            : AppColors.cream100,
                        foregroundColor: unreadCount > 0
                            ? AppColors.danger
                            : AppColors.navy900,
                      ),
                      icon: Icon(
                        unreadCount > 0
                            ? Icons.notifications_active_rounded
                            : Icons.notifications_none_rounded,
                        size: 21,
                      ),
                    ),
                    if (unreadCount > 0)
                      Positioned(
                        right: 2,
                        top: 2,
                        child: Container(
                          key: const Key('ai-notifications-badge'),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 5,
                            vertical: 1.5,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.danger,
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: Colors.white, width: 1.5),
                          ),
                          child: Text(
                            unreadCount > 9 ? '+9' : '+$unreadCount',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),

              // Account / Login logo button
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: InkWell(
                  key: const Key('account-auth-button'),
                  onTap: _openAccountSheet,
                  borderRadius: BorderRadius.circular(999),
                  child: isLoggedIn && auth.user != null
                      ? Stack(
                          clipBehavior: Clip.none,
                          children: [
                            CircleAvatar(
                              radius: 18,
                              backgroundColor: AppColors.navy900,
                              child: Text(
                                _initials(
                                  auth.user!.fullName.isNotEmpty
                                      ? auth.user!.fullName
                                      : auth.user!.email,
                                ),
                                style: const TextStyle(
                                  color: AppColors.gold500,
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            Positioned(
                              right: -1,
                              bottom: -1,
                              child: Container(
                                width: 10,
                                height: 10,
                                decoration: BoxDecoration(
                                  color: AppColors.success,
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: Colors.white,
                                    width: 1.5,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        )
                      : Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: AppColors.navy900,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: AppColors.gold500.withValues(alpha: 0.65),
                              width: 1.2,
                            ),
                          ),
                          child: const Icon(
                            Icons.login_rounded,
                            color: AppColors.gold500,
                            size: 18,
                          ),
                        ),
                ),
              ),
            ],
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(1),
              child: Container(height: 1, color: AppColors.borderWarm),
            ),
          ),
          body: RefreshIndicator(
            onRefresh: isLoggedIn ? vm.refreshAll : () async {},
            color: AppColors.navy900,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 28),
              children: [
                // Compact AI session status strip
                Row(
                  children: [
                    Expanded(
                      child: _HeaderStatusBadge(
                        text: isLoggedIn
                            ? vm.headerStatusText
                            : 'Chưa đăng nhập · Bấm biểu tượng góc phải',
                        online: online,
                      ),
                    ),
                    if (isLoggedIn) ...[
                      const SizedBox(width: 8),
                      IconButton(
                        tooltip: 'Làm mới',
                        onPressed: vm.refreshAll,
                        visualDensity: VisualDensity.compact,
                        icon: const Icon(
                          Icons.refresh_rounded,
                          size: 19,
                          color: AppColors.navy900,
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 10),

                if (!isLoggedIn) ...[
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Row(
                            children: [
                              Icon(
                                Icons.account_circle_outlined,
                                color: AppColors.navy900,
                                size: 22,
                              ),
                              SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  'Đăng nhập Chủ nhà yến',
                                  style: TextStyle(
                                    color: AppColors.navy900,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          const Text(
                            'Đăng nhập để tải danh sách Nhà yến, Camera AI, số liệu đếm chim và cảnh báo thiên địch thời gian thực.',
                            style: TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 12.5,
                              height: 1.4,
                            ),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton.icon(
                            onPressed: _openAccountSheet,
                            icon: const Icon(Icons.login_rounded, size: 18),
                            label: const Text('Đăng nhập ngay'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ] else ...[
                  if (vm.farmsError != null) ...[
                    _ErrorBanner(
                      title: 'Lỗi danh sách nhà yến',
                      message: vm.farmsError!,
                      onRetry: vm.initialize,
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (vm.camerasError != null) ...[
                    _ErrorBanner(
                      title: 'Chưa kết nối dịch vụ Camera AI',
                      message: vm.camerasError!,
                      isWarning: true,
                      onRetry: vm.refreshAll,
                    ),
                    const SizedBox(height: 10),
                  ],

                  // 3 compact selectors (Nhà yến, Khu vực, Camera)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        children: [
                          _FilterDropdown<String>(
                            label: 'Nhà yến',
                            value: vm.selectedFarmId,
                            items: vm.farms
                                .map(
                                  (f) => DropdownMenuItem<String>(
                                    value: f.id,
                                    child: Text(
                                      f.displayLabel,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                )
                                .toList(),
                            onChanged: (val) {
                              if (val != null) vm.selectFarm(val);
                            },
                            emptyLabel: vm.loadingFarms
                                ? 'Đang tải…'
                                : 'Chưa có nhà yến',
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: _FilterDropdown<String>(
                                  label: 'Khu vực',
                                  value: vm.selectedZoneId,
                                  items: [
                                    const DropdownMenuItem<String>(
                                      value: 'ALL',
                                      child: Text('Tất cả khu vực'),
                                    ),
                                    ...vm.zones.map(
                                      (z) => DropdownMenuItem<String>(
                                        value: z.id,
                                        child: Text(
                                          z.name,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ),
                                  ],
                                  onChanged: (val) {
                                    if (val != null) vm.selectZone(val);
                                  },
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _FilterDropdown<String>(
                                  label: 'Camera',
                                  value: selectedCam?.id,
                                  items: vm.cameras
                                      .map(
                                        (c) => DropdownMenuItem<String>(
                                          value: c.id,
                                          child: Text(
                                            c.displayLabel,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                      )
                                      .toList(),
                                  onChanged: (val) {
                                    if (val != null) vm.selectCamera(val);
                                  },
                                  emptyLabel: 'Không có camera',
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 12),

                  if (vm.loadingCameras && vm.cameras.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 40),
                      child: Center(
                        child: Column(
                          children: [
                            CircularProgressIndicator(color: AppColors.navy900),
                            SizedBox(height: 12),
                            Text(
                              'Đang kết nối camera AI...',
                              style: TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 13,
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  else ...[
                    BirdStatsRow(
                      aiView: vm.aiView,
                      hasCamera: vm.cameras.isNotEmpty,
                    ),
                    const SizedBox(height: 12),

                    LiveCameraPanel(viewModel: vm),
                    const SizedBox(height: 12),

                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.borderWarm),
                      ),
                      child: const Row(
                        children: [
                          Icon(
                            Icons.show_chart_rounded,
                            size: 18,
                            color: AppColors.textMuted,
                          ),
                          SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Biểu đồ xu hướng: Đang chờ kết nối Analytics API',
                              style: TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),

                    AudioPanel(controller: widget.speakerController),
                  ],
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}

class _HeaderStatusBadge extends StatelessWidget {
  const _HeaderStatusBadge({required this.text, required this.online});

  final String text;
  final bool online;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: online ? AppColors.successSoft : AppColors.offlineSoft,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: online ? AppColors.success : AppColors.offline,
              ),
            ),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                text,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: online
                      ? AppColors.successStrong
                      : AppColors.textSecondary,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FilterDropdown<T> extends StatelessWidget {
  const _FilterDropdown({
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
    this.emptyLabel,
  });

  final String label;
  final T? value;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?> onChanged;
  final String? emptyLabel;

  @override
  Widget build(BuildContext context) {
    final effectiveValue = items.any((i) => i.value == value) ? value : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AppColors.textMuted,
            fontSize: 11,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 4),
        DropdownButtonFormField<T>(
          initialValue: effectiveValue,
          isExpanded: true,
          decoration: const InputDecoration(
            isDense: true,
            contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          ),
          style: const TextStyle(
            color: AppColors.navy900,
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
          ),
          hint: Text(
            emptyLabel ?? '--',
            style: const TextStyle(color: AppColors.textMuted, fontSize: 12.5),
          ),
          items: items,
          onChanged: items.isEmpty ? null : onChanged,
        ),
      ],
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({
    required this.title,
    required this.message,
    this.isWarning = false,
    this.onRetry,
  });

  final String title;
  final String message;
  final bool isWarning;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final bg = isWarning ? AppColors.warningSoft : AppColors.dangerSoft;
    final fg = isWarning ? AppColors.warningStrong : AppColors.dangerStrong;
    final iconColor = isWarning ? AppColors.warning : AppColors.danger;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: iconColor.withValues(alpha: 0.4)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.warning_amber_rounded, color: iconColor, size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: fg,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  message,
                  style: TextStyle(color: fg, fontSize: 12, height: 1.35),
                ),
              ],
            ),
          ),
          if (onRetry != null)
            TextButton(
              onPressed: onRetry,
              child: Text(
                'Thử lại',
                style: TextStyle(color: fg, fontWeight: FontWeight.w700),
              ),
            ),
        ],
      ),
    );
  }
}
