import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';
import '../../models/swiftlets_models.dart';

/// Paints YOLO26n + ByteTrack bounding boxes directly over the 16:9 camera stage.
/// Colors match `LiveCameraCard.jsx`: swiftlet `#2ECC71`, rat/snake `#E74C3C`.
class DetectionPainter extends CustomPainter {
  const DetectionPainter({
    required this.detections,
    required this.frameWidth,
    required this.frameHeight,
  });

  final List<DetectionItem> detections;
  final int frameWidth;
  final int frameHeight;

  @override
  void paint(Canvas canvas, Size size) {
    if (detections.isEmpty || frameWidth <= 0 || frameHeight <= 0) return;

    final scaleX = size.width / frameWidth;
    final scaleY = size.height / frameHeight;

    for (final det in detections) {
      final color =
          det.isSwiftlet ? AppColors.swiftletBox : AppColors.predatorBox;

      final left = (det.bbox.x1 * scaleX).clamp(0.0, size.width);
      final top = (det.bbox.y1 * scaleY).clamp(0.0, size.height);
      final right = (det.bbox.x2 * scaleX).clamp(0.0, size.width);
      final bottom = (det.bbox.y2 * scaleY).clamp(0.0, size.height);

      final rect = Rect.fromLTRB(left, top, right, bottom);
      if (rect.width <= 1 || rect.height <= 1) continue;

      final boxPaint = Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.0;

      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, const Radius.circular(4)),
        boxPaint,
      );

      final confPct = (det.confidence * 100).round();
      final trackSuffix =
          det.displayTrackId != null ? ' #${det.displayTrackId}' : '';
      final label = '${det.classLabel} $confPct%$trackSuffix';

      final textPainter = TextPainter(
        text: TextSpan(
          text: label,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 10,
            fontWeight: FontWeight.w700,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout(maxWidth: size.width);

      final pillHeight = textPainter.height + 4;
      final pillWidth = textPainter.width + 8;
      final pillTop =
          (top - pillHeight - 2) >= 0 ? (top - pillHeight - 2) : top + 2;
      final pillLeft = left.clamp(0.0, (size.width - pillWidth).clamp(0.0, size.width));

      final pillRect = Rect.fromLTWH(pillLeft, pillTop, pillWidth, pillHeight);
      canvas.drawRRect(
        RRect.fromRectAndRadius(pillRect, const Radius.circular(4)),
        Paint()..color = color.withValues(alpha: 0.9),
      );
      textPainter.paint(canvas, Offset(pillLeft + 4, pillTop + 2));
    }
  }

  @override
  bool shouldRepaint(covariant DetectionPainter oldDelegate) {
    return oldDelegate.detections != detections ||
        oldDelegate.frameWidth != frameWidth ||
        oldDelegate.frameHeight != frameHeight;
  }
}
