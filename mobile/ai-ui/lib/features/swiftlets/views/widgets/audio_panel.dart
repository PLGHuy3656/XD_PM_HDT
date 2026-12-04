import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../services/speaker_controller.dart';

class AudioPanel extends StatelessWidget {
  const AudioPanel({
    super.key,
    required this.controller,
  });

  final ISpeakerController controller;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        return Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Hệ thống Âm thanh Nhà yến',
                            style: TextStyle(
                              color: AppColors.navy900,
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          SizedBox(height: 2),
                          Text(
                            '2 kênh loa nghiệp vụ phát cục bộ (không giả lập ACK phần cứng IoT).',
                            style: TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.gold100,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        controller.mode,
                        style: const TextStyle(
                          color: AppColors.gold700,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _SpeakerChannelCard(
                  meta: SpeakerChannelMeta.call,
                  state: controller.stateFor(SpeakerChannelId.call),
                  mode: controller.mode,
                  onToggle: () => controller.toggle(SpeakerChannelId.call),
                  onVolumeChanged: (v) =>
                      controller.setVolume(SpeakerChannelId.call, v),
                ),
                const SizedBox(height: 10),
                _SpeakerChannelCard(
                  meta: SpeakerChannelMeta.lullaby,
                  state: controller.stateFor(SpeakerChannelId.lullaby),
                  mode: controller.mode,
                  onToggle: () => controller.toggle(SpeakerChannelId.lullaby),
                  onVolumeChanged: (v) =>
                      controller.setVolume(SpeakerChannelId.lullaby, v),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _SpeakerChannelCard extends StatelessWidget {
  const _SpeakerChannelCard({
    required this.meta,
    required this.state,
    required this.mode,
    required this.onToggle,
    required this.onVolumeChanged,
  });

  final SpeakerChannelMeta meta;
  final SpeakerChannelState state;
  final String mode;
  final VoidCallback onToggle;
  final ValueChanged<int> onVolumeChanged;

  @override
  Widget build(BuildContext context) {
    final isPlaying = state.isPlaying;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isPlaying ? AppColors.gold50 : AppColors.surfaceSoft,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isPlaying
              ? AppColors.gold500.withValues(alpha: 0.6)
              : AppColors.borderWarm,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: AppColors.gold100,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Icon(
                  isPlaying
                      ? Icons.volume_up_rounded
                      : Icons.volume_off_rounded,
                  size: 18,
                  color: AppColors.gold700,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      meta.name,
                      style: const TextStyle(
                        color: AppColors.navy900,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      meta.description,
                      style: const TextStyle(
                        color: AppColors.textMuted,
                        fontSize: 11.5,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: isPlaying
                      ? AppColors.successSoft
                      : AppColors.offlineSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  state.statusCode,
                  style: TextStyle(
                    color: isPlaying
                        ? AppColors.successStrong
                        : AppColors.textSecondary,
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Text(
                'Âm lượng: ${state.volume}%',
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Slider(
                  value: state.volume.toDouble(),
                  min: 0,
                  max: 100,
                  divisions: 100,
                  onChanged: (v) => onVolumeChanged(v.round()),
                ),
              ),
            ],
          ),
          if (state.error != null) ...[
            Text(
              state.error!,
              style: const TextStyle(
                color: AppColors.dangerStrong,
                fontSize: 11.5,
              ),
            ),
            const SizedBox(height: 6),
          ],
          SizedBox(
            height: 38,
            child: ElevatedButton.icon(
              onPressed: onToggle,
              style: ElevatedButton.styleFrom(
                backgroundColor:
                    isPlaying ? AppColors.danger : AppColors.navy900,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                textStyle: const TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
              icon: Icon(
                isPlaying ? Icons.stop_rounded : Icons.play_arrow_rounded,
                size: 18,
              ),
              label: Text(
                isPlaying ? 'Tắt / Dừng phát' : 'Bật phát Demo',
              ),
            ),
          ),
        ],
      ),
    );
  }
}
