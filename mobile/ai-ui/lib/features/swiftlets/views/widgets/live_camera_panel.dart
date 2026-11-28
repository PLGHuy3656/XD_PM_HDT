import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../models/swiftlets_models.dart';
import '../../viewmodels/swiftlets_viewmodel.dart';
import 'detection_painter.dart';

class LiveCameraPanel extends StatelessWidget {
  const LiveCameraPanel({
    super.key,
    required this.viewModel,
  });

  final SwiftletsViewModel viewModel;

  Future<void> _pickAndUploadMp4(BuildContext context) async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['mp4'],
      withData: true,
    );
    if (result == null || result.files.isEmpty) return;
    final picked = result.files.first;
    final bytes = picked.bytes;
    if (bytes == null) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Không đọc được dữ liệu file MP4 đã chọn.'),
          ),
        );
      }
      return;
    }
    await viewModel.uploadLocalVideo(fileName: picked.name, bytes: bytes);
  }

  @override
  Widget build(BuildContext context) {
    final camera = viewModel.selectedCamera;
    if (camera == null) {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: const [
              Text(
                'Camera AI',
                style: TextStyle(
                  color: AppColors.navy900,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              SizedBox(height: 6),
              Text(
                'Chưa có camera AI được đăng ký cho nhà yến này.',
                style: TextStyle(color: AppColors.textSecondary, fontSize: 13),
              ),
            ],
          ),
        ),
      );
    }

    final view = viewModel.aiView;
    final running = view.running;
    final unavailable = viewModel.sessionState == AiSessionState.unavailable;
    final uploading = viewModel.uploadStatus.state == VideoUploadState.uploading;
    final frameBytes = viewModel.frameJpegBytes;
    final detFrame = viewModel.detectionFrame;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Header
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: running
                                  ? AppColors.success
                                  : AppColors.offline,
                            ),
                          ),
                          const SizedBox(width: 7),
                          Expanded(
                            child: Text(
                              'Camera AI · ${camera.code}',
                              style: const TextStyle(
                                color: AppColors.navy900,
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        camera.name,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                _SourceBadge(sourceMode: view.sourceMode),
              ],
            ),

            const SizedBox(height: 12),

            // 16:9 Video Stage + Bounding Box CustomPainter
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: AspectRatio(
                aspectRatio: 16 / 9,
                child: Container(
                  color: AppColors.navy950,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      if ((view.sourceMode == 'SAMPLE_15S' ||
                              view.sourceMode == 'DEMO_VIDEO') &&
                          frameBytes != null)
                        Image.memory(
                          frameBytes,
                          fit: BoxFit.fill,
                          gaplessPlayback: true,
                        )
                      else if (running &&
                          (view.sourceMode == 'SAMPLE_15S' ||
                              view.sourceMode == 'DEMO_VIDEO' ||
                              view.sourceMode == 'UPLOADED_VIDEO'))
                        Center(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Text(
                              view.sourceMode == 'SAMPLE_15S'
                                  ? 'Đang nạp khung hình từ video mẫu 15s (INT05)…'
                                  : view.sourceMode == 'UPLOADED_VIDEO'
                                      ? 'Đang phân tích video đã tải lên — hiển thị khung nhận diện AI.'
                                      : 'Sơ đồ vị trí phát hiện AI trên video kiểm thử.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: Colors.white.withValues(alpha: 0.78),
                                fontSize: 12,
                              ),
                            ),
                          ),
                        )
                      else
                        Center(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  unavailable
                                      ? Icons.cloud_off_rounded
                                      : Icons.videocam_off_outlined,
                                  color: Colors.white.withValues(alpha: 0.6),
                                  size: 28,
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  unavailable
                                      ? 'Dịch vụ AI không khả dụng'
                                      : 'Chưa có phiên AI đang chạy',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  unavailable
                                      ? 'Không kết nối được AI Service. Không hiển thị dữ liệu thay thế.'
                                      : 'Chọn "Video mẫu 15s", "Video kiểm thử" hoặc "Video từ máy (.mp4)" bên dưới.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: Colors.white.withValues(alpha: 0.7),
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      if (running && view.detections.isNotEmpty)
                        CustomPaint(
                          painter: DetectionPainter(
                            detections: view.detections,
                            frameWidth:
                                detFrame?.frameWidth ?? view.status?.width ?? 640,
                            frameHeight: detFrame?.frameHeight ??
                                view.status?.height ??
                                480,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),

            const SizedBox(height: 10),

            // Compact action chips (NO fake webcam button)
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                _ActionChipButton(
                  icon: Icons.play_circle_outline_rounded,
                  label: 'Video mẫu 15s',
                  active: view.sourceMode == 'SAMPLE_15S' && running,
                  onPressed: unavailable ? null : viewModel.startSample15s,
                ),
                _ActionChipButton(
                  icon: Icons.science_outlined,
                  label: 'Video kiểm thử',
                  active: view.sourceMode == 'DEMO_VIDEO' && running,
                  onPressed: unavailable ? null : viewModel.startDemoVideo,
                ),
                _ActionChipButton(
                  icon: Icons.upload_file_outlined,
                  label: uploading ? 'Đang tải MP4…' : 'Video từ máy (.mp4)',
                  active: view.sourceMode == 'UPLOADED_VIDEO' && running,
                  onPressed: (unavailable || uploading)
                      ? null
                      : () => _pickAndUploadMp4(context),
                ),
                _ActionChipButton(
                  icon: Icons.tune_rounded,
                  label: viewModel.strictFilter
                      ? 'Lọc nhiễu: Nghiêm ngặt'
                      : 'Lọc nhiễu: Chuẩn V2',
                  active: viewModel.strictFilter,
                  onPressed: unavailable ? null : viewModel.toggleStrictFilter,
                ),
                _ActionChipButton(
                  icon: Icons.stop_circle_outlined,
                  label: 'Dừng',
                  danger: true,
                  onPressed:
                      (!running && !uploading) ? null : viewModel.stopSession,
                ),
              ],
            ),

            const SizedBox(height: 10),

            // Source note
            Text(
              view.source.note,
              style: const TextStyle(
                color: AppColors.textMuted,
                fontSize: 11.5,
                height: 1.35,
              ),
            ),

            // Upload status feedback
            if (viewModel.uploadStatus.state != VideoUploadState.idle) ...[
              const SizedBox(height: 8),
              _InlineBanner(
                isError: viewModel.uploadStatus.error != null,
                text: _buildUploadMessage(viewModel.uploadStatus, view),
              ),
            ],

            // Action / Runtime error feedback
            if (viewModel.actionError != null || view.error != null) ...[
              const SizedBox(height: 8),
              _InlineBanner(
                isError: true,
                text: viewModel.actionError ?? view.error!,
              ),
            ],

            const SizedBox(height: 10),
            const Divider(height: 1, color: AppColors.borderWarm),
            const SizedBox(height: 10),

            // Runtime telemetry strip
            Wrap(
              spacing: 14,
              runSpacing: 8,
              children: [
                _MetaItem(label: 'Trạng thái AI', value: view.runtimeLabel),
                _MetaItem(
                  label: 'Model / Tracker',
                  value: view.status != null
                      ? '${view.status!.modelVersion} · ${view.status!.trackerType}'
                      : '--',
                ),
                _MetaItem(
                  label: 'FPS xử lý',
                  value: running ? view.status!.fps.toStringAsFixed(1) : '--',
                ),
                _MetaItem(
                  label: 'Khung đã xử lý',
                  value: view.status != null
                      ? '${view.status!.processedFrames}'
                      : '--',
                ),
                _MetaItem(
                  label: 'Cập nhật khung',
                  value: formatRelativeTimeVi(view.status?.lastFrameAt),
                ),
              ],
            ),

            // Latest detections summary
            if (running) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.surfaceSoft,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppColors.borderWarm),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Phát hiện mới nhất',
                      style: TextStyle(
                        color: AppColors.navy900,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    if (view.detections.isEmpty)
                      const Text(
                        'Không có đối tượng trong khung gần nhất',
                        style: TextStyle(
                          color: AppColors.textMuted,
                          fontSize: 11.5,
                        ),
                      )
                    else
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: view.detections.take(6).map((d) {
                          final color = d.isSwiftlet
                              ? AppColors.success
                              : AppColors.danger;
                          final track = d.displayTrackId != null
                              ? ' #${d.displayTrackId}'
                              : '';
                          return Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: color.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '${d.classLabel} ${(d.confidence * 100).round()}%$track',
                              style: TextStyle(
                                color: color,
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  String _buildUploadMessage(
    VideoUploadStatus upload,
    ResolvedAiCameraView view,
  ) {
    final prefix = upload.fileName != null
        ? '${upload.fileName} (${upload.sizeMb ?? 0} MB) · '
        : '';
    if (upload.state == VideoUploadState.uploading) {
      return '$prefixĐang tải video lên AI Service…';
    }
    if (upload.error != null) {
      return '$prefix${upload.error}';
    }
    if (view.completed) {
      return '${prefix}AI đã xử lý xong toàn bộ video — số liệu thuộc phiên này.';
    }
    if (view.running) {
      return '${prefix}AI đang xử lý video đã tải lên.';
    }
    return '${prefix}Phiên phân tích video đã kết thúc.';
  }
}

class _SourceBadge extends StatelessWidget {
  const _SourceBadge({required this.sourceMode});

  final String sourceMode;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (sourceMode) {
      'SAMPLE_15S' || 'DEMO_VIDEO' => (AppColors.warningSoft, AppColors.warningStrong),
      'UPLOADED_VIDEO' || 'LAN_CAMERA' => (AppColors.infoSoft, AppColors.navy900),
      'UNAVAILABLE' => (AppColors.dangerSoft, AppColors.dangerStrong),
      _ => (AppColors.offlineSoft, AppColors.textSecondary),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        sourceMode,
        style: TextStyle(
          color: fg,
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.3,
        ),
      ),
    );
  }
}

class _ActionChipButton extends StatelessWidget {
  const _ActionChipButton({
    required this.icon,
    required this.label,
    required this.onPressed,
    this.active = false,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onPressed;
  final bool active;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final disabled = onPressed == null;
    final bg = disabled
        ? AppColors.offlineSoft
        : danger
            ? AppColors.dangerSoft
            : active
                ? AppColors.navy900
                : AppColors.cream100;
    final fg = disabled
        ? AppColors.offline
        : danger
            ? AppColors.dangerStrong
            : active
                ? Colors.white
                : AppColors.navy900;

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        onTap: onPressed,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: disabled
                  ? AppColors.borderWarm
                  : danger
                      ? AppColors.danger.withValues(alpha: 0.35)
                      : active
                          ? AppColors.navy900
                          : AppColors.borderWarm,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 15, color: fg),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  color: fg,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _InlineBanner extends StatelessWidget {
  const _InlineBanner({required this.isError, required this.text});

  final bool isError;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(9),
      decoration: BoxDecoration(
        color: isError ? AppColors.dangerSoft : AppColors.gold50,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isError
              ? AppColors.danger.withValues(alpha: 0.35)
              : AppColors.gold500.withValues(alpha: 0.4),
        ),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: isError ? AppColors.dangerStrong : AppColors.navy900,
          fontSize: 12,
        ),
      ),
    );
  }
}

class _MetaItem extends StatelessWidget {
  const _MetaItem({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          style: const TextStyle(color: AppColors.textMuted, fontSize: 10.5),
        ),
        const SizedBox(height: 1),
        Text(
          value,
          style: const TextStyle(
            color: AppColors.navy900,
            fontSize: 12,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }
}
