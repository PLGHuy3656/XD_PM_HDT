import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../models/swiftlets_models.dart';
import '../../viewmodels/swiftlets_viewmodel.dart';
import 'ai_events_list.dart';

/// BottomSheet opened when tapping the top-right AI notification bell.
/// Strictly separates:
/// 1. Real-time predator alerts detected during the CURRENT running camera session.
/// 2. Collapsible server-persisted historical AI events (collapsed by default so
///    stale history never looks like an active alert when the camera is off).
class AiNotificationsSheet extends StatelessWidget {
  const AiNotificationsSheet({
    super.key,
    required this.viewModel,
    required this.isAuthenticated,
    required this.onRequestLogin,
  });

  final SwiftletsViewModel viewModel;
  final bool isAuthenticated;
  final VoidCallback onRequestLogin;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final view = viewModel.aiView;
        final liveAlerts = viewModel.liveNotifications;

        return DraggableScrollableSheet(
          initialChildSize: 0.72,
          minChildSize: 0.45,
          maxChildSize: 0.92,
          expand: false,
          builder: (context, scrollController) {
            return Container(
              decoration: const BoxDecoration(
                color: AppColors.appBg,
                borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
              ),
              child: Column(
                children: [
                  const SizedBox(height: 10),
                  Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: AppColors.borderWarm,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
                    child: Row(
                      children: [
                        Container(
                          width: 34,
                          height: 34,
                          decoration: BoxDecoration(
                            color: AppColors.gold100,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(
                            Icons.notifications_active_outlined,
                            color: AppColors.gold700,
                            size: 19,
                          ),
                        ),
                        const SizedBox(width: 10),
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Thông báo AI & Thiên địch',
                                style: TextStyle(
                                  color: AppColors.navy900,
                                  fontSize: 15.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              Text(
                                'Đồng bộ trực tiếp với phiên Camera AI đang chạy',
                                style: TextStyle(
                                  color: AppColors.textMuted,
                                  fontSize: 11.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          onPressed: () => Navigator.of(context).pop(),
                          icon: const Icon(Icons.close_rounded, size: 20),
                        ),
                      ],
                    ),
                  ),
                  const Divider(height: 1, color: AppColors.borderWarm),
                  Expanded(
                    child: !isAuthenticated
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(24),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(
                                    Icons.lock_outline_rounded,
                                    size: 32,
                                    color: AppColors.textMuted,
                                  ),
                                  const SizedBox(height: 10),
                                  const Text(
                                    'Đăng nhập để xem thông báo AI từ nhà yến của bạn.',
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 13,
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                  ElevatedButton(
                                    onPressed: () {
                                      Navigator.of(context).pop();
                                      onRequestLogin();
                                    },
                                    child: const Text('Đăng nhập ngay'),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : ListView(
                            controller: scrollController,
                            padding: const EdgeInsets.all(14),
                            children: [
                              // Section 1: Real-time alerts for the CURRENT active camera session
                              if (!view.running)
                                Card(
                                  child: Padding(
                                    padding: const EdgeInsets.all(14),
                                    child: Row(
                                      children: [
                                        const Icon(
                                          Icons.videocam_off_outlined,
                                          color: AppColors.textMuted,
                                          size: 22,
                                        ),
                                        const SizedBox(width: 10),
                                        const Expanded(
                                          child: Text(
                                            'Chưa có phiên Camera AI đang chạy. Bật "Video mẫu 15s", "Video kiểm thử" hoặc "Video từ máy" để nhận thông báo thiên địch thời gian thực.',
                                            style: TextStyle(
                                              color: AppColors.textSecondary,
                                              fontSize: 12.5,
                                              height: 1.4,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                )
                              else if (liveAlerts.isEmpty)
                                Card(
                                  child: Padding(
                                    padding: const EdgeInsets.all(14),
                                    child: Row(
                                      children: [
                                        const Icon(
                                          Icons.verified_user_outlined,
                                          color: AppColors.success,
                                          size: 22,
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: Text(
                                            'Camera AI đang hoạt động (${view.source.shortLabel}) — chưa phát hiện thiên địch trong phiên này.',
                                            style: const TextStyle(
                                              color: AppColors.textSecondary,
                                              fontSize: 12.5,
                                              height: 1.4,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                )
                              else ...[
                                Row(
                                  children: [
                                    const Expanded(
                                      child: Text(
                                        'Phát hiện thời gian thực (phiên hiện tại)',
                                        style: TextStyle(
                                          color: AppColors.navy900,
                                          fontSize: 13,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                    TextButton(
                                      onPressed: viewModel.clearLiveNotifications,
                                      style: TextButton.styleFrom(
                                        foregroundColor: AppColors.dangerStrong,
                                        visualDensity: VisualDensity.compact,
                                      ),
                                      child: const Text(
                                        'Đã hiểu tất cả',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                ...liveAlerts.map(
                                  (alert) => Padding(
                                    padding: const EdgeInsets.only(bottom: 8),
                                    child: Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: AppColors.dangerSoft,
                                        borderRadius: BorderRadius.circular(14),
                                        border: Border.all(
                                          color: AppColors.danger
                                              .withValues(alpha: 0.45),
                                        ),
                                      ),
                                      child: Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          const Icon(
                                            Icons.warning_amber_rounded,
                                            color: AppColors.danger,
                                            size: 20,
                                          ),
                                          const SizedBox(width: 10),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  alert.title,
                                                  style: const TextStyle(
                                                    color: AppColors.dangerStrong,
                                                    fontSize: 12.5,
                                                    fontWeight: FontWeight.w800,
                                                  ),
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                  'Độ tin cậy: ${alert.confidencePercent}%'
                                                  '${alert.frameId != null ? ' · Frame #${alert.frameId}' : ''}'
                                                  ' · ${formatRelativeTimeVi(alert.capturedAt)}'
                                                  '${(view.sourceMode == 'SAMPLE_15S' || view.sourceMode == 'DEMO_VIDEO') ? '\nChế độ Demo — chỉ cảnh báo UI, không gửi FCM thật.' : ''}',
                                                  style: const TextStyle(
                                                    color: AppColors.dangerStrong,
                                                    fontSize: 11.5,
                                                    height: 1.35,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ],

                              const SizedBox(height: 12),

                              // Section 2: Collapsible historical server events (collapsed by default)
                              Card(
                                clipBehavior: Clip.antiAlias,
                                child: ExpansionTile(
                                  initiallyExpanded: false,
                                  tilePadding: const EdgeInsets.symmetric(
                                    horizontal: 14,
                                    vertical: 2,
                                  ),
                                  childrenPadding: const EdgeInsets.fromLTRB(
                                    10,
                                    0,
                                    10,
                                    10,
                                  ),
                                  title: Text(
                                    'Lịch sử sự kiện AI đã lưu (${viewModel.events.length})',
                                    style: const TextStyle(
                                      color: AppColors.navy900,
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  subtitle: const Text(
                                    'Dữ liệu từ các phiên trước trên máy chủ',
                                    style: TextStyle(
                                      color: AppColors.textMuted,
                                      fontSize: 11.5,
                                    ),
                                  ),
                                  children: [
                                    AiEventsList(
                                      events: viewModel.events,
                                      state: viewModel.eventsState,
                                      cameraNameMap: viewModel.cameraNameMap,
                                      zoneNameMap: viewModel.zoneNameMap,
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}
