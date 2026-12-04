import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../models/swiftlets_models.dart';

class AiEventsList extends StatelessWidget {
  const AiEventsList({
    super.key,
    required this.events,
    required this.state,
    required this.cameraNameMap,
    required this.zoneNameMap,
  });

  final List<AiEvent> events;
  final AiEventsLoadState state;
  final Map<String, String> cameraNameMap;
  final Map<String, String> zoneNameMap;

  String _stateMessage(AiEventsLoadState s) {
    return switch (s) {
      AiEventsLoadState.idle => 'Chọn nhà yến để xem sự kiện AI.',
      AiEventsLoadState.loading => 'Đang tải sự kiện AI…',
      AiEventsLoadState.empty => 'Chưa ghi nhận sự kiện AI nào cho nhà yến này.',
      AiEventsLoadState.forbidden =>
        'Không có quyền xem sự kiện AI của nhà yến này.',
      AiEventsLoadState.unavailable =>
        'AI Service không khả dụng — chưa đọc được sự kiện AI.',
      AiEventsLoadState.error => 'Không tải được sự kiện AI.',
      AiEventsLoadState.ok => '',
    };
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Sự kiện AI gần đây',
              style: TextStyle(
                color: AppColors.navy900,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 2),
            const Text(
              'Sự kiện thiên địch do AI camera phát hiện (đếm chim là thống kê, không phải sự kiện).',
              style: TextStyle(color: AppColors.textSecondary, fontSize: 12),
            ),
            const SizedBox(height: 12),
            if (events.isEmpty)
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: state == AiEventsLoadState.unavailable ||
                          state == AiEventsLoadState.error ||
                          state == AiEventsLoadState.forbidden
                      ? AppColors.dangerSoft
                      : AppColors.surfaceSoft,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.borderWarm),
                ),
                child: Row(
                  children: [
                    if (state == AiEventsLoadState.loading)
                      const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else
                      Icon(
                        state == AiEventsLoadState.empty ||
                                state == AiEventsLoadState.idle
                            ? Icons.info_outline_rounded
                            : Icons.warning_amber_rounded,
                        size: 18,
                        color: state == AiEventsLoadState.empty ||
                                state == AiEventsLoadState.idle
                            ? AppColors.textMuted
                            : AppColors.danger,
                      ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _stateMessage(state),
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  ],
                ),
              )
            else
              ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: events.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final e = events[index];
                  final camLabel = cameraNameMap[e.cameraId] ?? e.cameraId;
                  final zoneLabel = e.zoneId != null
                      ? (zoneNameMap[e.zoneId!] ?? e.zoneId!)
                      : null;
                  final location = zoneLabel != null
                      ? '$camLabel · $zoneLabel'
                      : camLabel;
                  final confPct = e.confidencePercent;

                  return Container(
                    padding: const EdgeInsets.all(11),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceSoft,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.borderWarm),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: 32,
                          height: 32,
                          decoration: BoxDecoration(
                            color: AppColors.dangerSoft,
                            borderRadius: BorderRadius.circular(9),
                          ),
                          child: const Icon(
                            Icons.priority_high_rounded,
                            color: AppColors.danger,
                            size: 18,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      e.title,
                                      style: const TextStyle(
                                        color: AppColors.navy900,
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: AppColors.dangerSoft,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      confPct != null ? '$confPct%' : '--',
                                      style: const TextStyle(
                                        color: AppColors.dangerStrong,
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 3),
                              Text(
                                location,
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 12,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Row(
                                children: [
                                  const Icon(
                                    Icons.schedule_rounded,
                                    size: 13,
                                    color: AppColors.textMuted,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    formatRelativeTimeVi(e.detectedAt),
                                    style: const TextStyle(
                                      color: AppColors.textMuted,
                                      fontSize: 11,
                                    ),
                                  ),
                                  const Spacer(),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: AppColors.offlineSoft,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Text(
                                      e.sourceMode ?? 'Thiên địch',
                                      style: const TextStyle(
                                        color: AppColors.textSecondary,
                                        fontSize: 10,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
          ],
        ),
      ),
    );
  }
}
