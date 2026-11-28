import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../models/swiftlets_models.dart';

class BirdStatsRow extends StatelessWidget {
  const BirdStatsRow({
    super.key,
    required this.aiView,
    required this.hasCamera,
  });

  final ResolvedAiCameraView aiView;
  final bool hasCamera;

  @override
  Widget build(BuildContext context) {
    final counts = aiView.counts;
    final scope =
        aiView.completed ? 'video đã phân tích' : 'phiên AI hiện tại';
    final unavailableLabel = !hasCamera ? 'Chưa có camera AI' : 'Chưa có dữ liệu';

    final entriesValue = counts != null ? '${counts.entryCount}' : '—';
    final exitsValue = counts != null ? '${counts.exitCount}' : '—';
    final returnRate = counts?.returnRatePercent;
    final returnRateValue = returnRate != null ? '$returnRate' : '—';

    return Row(
      children: [
        Expanded(
          child: _KpiCard(
            icon: Icons.south_east_rounded,
            label: 'Vào tổ $scope',
            value: entriesValue,
            unit: counts != null ? 'lượt' : unavailableLabel,
            isUnavailable: counts == null,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _KpiCard(
            icon: Icons.north_east_rounded,
            label: 'Xuất đàn $scope',
            value: exitsValue,
            unit: counts != null ? 'lượt' : unavailableLabel,
            isUnavailable: counts == null,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _KpiCard(
            icon: Icons.autorenew_rounded,
            label: 'Tỷ lệ về tổ (%)',
            value: returnRateValue,
            unit: returnRate != null ? '%' : unavailableLabel,
            isUnavailable: returnRate == null,
            highlight: true,
          ),
        ),
      ],
    );
  }
}

class _KpiCard extends StatelessWidget {
  const _KpiCard({
    required this.icon,
    required this.label,
    required this.value,
    required this.unit,
    required this.isUnavailable,
    this.highlight = false,
  });

  final IconData icon;
  final String label;
  final String value;
  final String unit;
  final bool isUnavailable;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(11),
      decoration: BoxDecoration(
        color: highlight ? AppColors.gold50 : AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: highlight
              ? AppColors.gold500.withValues(alpha: 0.45)
              : AppColors.borderWarm,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: AppColors.gold100,
                  borderRadius: BorderRadius.circular(7),
                ),
                child: Icon(icon, size: 14, color: AppColors.gold700),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            value,
            style: TextStyle(
              color: isUnavailable ? AppColors.textMuted : AppColors.navy900,
              fontSize: 20,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            unit,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.textMuted,
              fontSize: 10.5,
            ),
          ),
        ],
      ),
    );
  }
}
