import 'package:flutter/material.dart';

/// Design tokens mapped 1:1 from `frontend/src/styles/tokens.css`.
class AppColors {
  const AppColors._();

  // Brand & Surfaces
  static const Color navy950 = Color(0xFF0B2138);
  static const Color navy900 = Color(0xFF102E4A);
  static const Color navy800 = Color(0xFF14283D);
  static const Color navy700 = Color(0xFF183C5C);

  static const Color gold700 = Color(0xFFA96F16);
  static const Color gold600 = Color(0xFFBD7B19);
  static const Color gold500 = Color(0xFFD5A43A);
  static const Color gold100 = Color(0xFFF6EAD1);
  static const Color gold50 = Color(0xFFFFFAF0);

  static const Color appBg = Color(0xFFF8F4EB);
  static const Color cream200 = Color(0xFFF4E8D3);
  static const Color cream100 = Color(0xFFFAF7EF);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceSoft = Color(0xFFFBFAF7);
  static const Color borderWarm = Color(0xFFE8E1D5);

  // Typography
  static const Color textPrimary = navy900;
  static const Color textSecondary = Color(0xFF536779);
  static const Color textMuted = Color(0xFF758696);

  // Semantic Status
  static const Color success = Color(0xFF359467);
  static const Color successSoft = Color(0xFFEAF5EE);
  static const Color successStrong = Color(0xFF236848);

  static const Color warning = Color(0xFFD08C29);
  static const Color warningSoft = Color(0xFFFFF4DF);
  static const Color warningStrong = Color(0xFF945F15);

  static const Color danger = Color(0xFFC85B52);
  static const Color dangerSoft = Color(0xFFFDEAEA);
  static const Color dangerStrong = Color(0xFF8C3B34);

  static const Color info = Color(0xFF547F9D);
  static const Color infoSoft = Color(0xFFEDF2F5);

  static const Color offline = Color(0xFF8C98A4);
  static const Color offlineSoft = Color(0xFFEEF2F5);

  // Detection Bounding Box Overlay (matching LiveCameraCard.jsx)
  static const Color swiftletBox = Color(0xFF2ECC71);
  static const Color predatorBox = Color(0xFFE74C3C);
}

class AppTheme {
  const AppTheme._();

  static ThemeData get light {
    final base = ThemeData(
      useMaterial3: true,
      colorScheme: const ColorScheme.light(
        primary: AppColors.navy900,
        onPrimary: Colors.white,
        secondary: AppColors.gold500,
        onSecondary: AppColors.navy950,
        surface: AppColors.surface,
        onSurface: AppColors.textPrimary,
        error: AppColors.danger,
        onError: Colors.white,
        outline: AppColors.borderWarm,
      ),
      scaffoldBackgroundColor: AppColors.appBg,
    );

    return base.copyWith(
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.navy900,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: AppColors.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: AppColors.borderWarm),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: AppColors.surface,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.borderWarm),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.borderWarm),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.gold600, width: 1.5),
        ),
        labelStyle: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
        hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.navy900,
          foregroundColor: Colors.white,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        ),
      ),
      sliderTheme: SliderThemeData(
        activeTrackColor: AppColors.gold600,
        inactiveTrackColor: AppColors.cream200,
        thumbColor: AppColors.navy900,
        overlayColor: AppColors.gold500.withValues(alpha: 0.18),
      ),
    );
  }
}
