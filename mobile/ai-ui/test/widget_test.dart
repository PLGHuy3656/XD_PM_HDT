import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:swiftletcare_mobile/core/config/app_config.dart';
import 'package:swiftletcare_mobile/core/network/api_client.dart';
import 'package:swiftletcare_mobile/core/theme/app_theme.dart';
import 'package:swiftletcare_mobile/features/auth/models/auth_user.dart';
import 'package:swiftletcare_mobile/features/auth/repositories/auth_repository.dart';
import 'package:swiftletcare_mobile/features/auth/viewmodels/auth_viewmodel.dart';
import 'package:swiftletcare_mobile/features/swiftlets/models/swiftlets_models.dart';
import 'package:swiftletcare_mobile/features/swiftlets/repositories/swiftlets_repository.dart';
import 'package:swiftletcare_mobile/features/swiftlets/services/speaker_controller.dart';
import 'package:swiftletcare_mobile/features/swiftlets/viewmodels/swiftlets_viewmodel.dart';
import 'package:swiftletcare_mobile/features/swiftlets/views/swiftlets_screen.dart';

class _FakeAuthRepository implements IAuthRepository {
  static const demoUser = AuthUser(
    id: 'user-1',
    email: 'owner.a.demo@nestmate.dev',
    fullName: 'Chủ trại Demo A',
    status: 'ACTIVE',
    roles: ['FARM_OWNER'],
  );

  @override
  Future<LoginResult> login({
    required String email,
    required String password,
  }) async =>
      const LoginResult(accessToken: 'fake-jwt-token', user: demoUser);

  @override
  Future<AuthUser> fetchMe() async => demoUser;
}

class _FakeSwiftletsRepository implements ISwiftletsRepository {
  bool uploadCalled = false;
  bool simulatePredatorOnline = false;
  bool simulateStalePredatorWhenOffline = false;

  @override
  Future<List<Farm>> getFarms() async => const [
        Farm(
          id: 'farm-1',
          code: 'DEMO-FARM-01',
          name: 'Nhà yến Demo 01',
        ),
      ];

  @override
  Future<List<Zone>> getFarmZones(String farmId) async => const [
        Zone(id: 'z-1', farmId: 'farm-1', code: 'Z01', name: 'Tầng 1'),
      ];

  @override
  Future<List<CameraDevice>> getCameras({required String farmId}) async =>
      const [
        CameraDevice(
          id: 'CAM-01',
          code: 'CAM-01',
          name: 'Camera AI Lối Vào',
          farmId: 'farm-1',
        ),
      ];

  @override
  Future<AiStatus> getCameraStatus(String cameraId) async {
    if (simulatePredatorOnline) {
      return const AiStatus(
        cameraId: 'CAM-01',
        status: 'ONLINE',
        sourceConnected: true,
        inferenceStatus: 'RUNNING',
        fps: 12.0,
        width: 1280,
        height: 720,
        modelVersion: 'best',
        trackerType: 'bytetrack',
        processedFrames: 100,
        sourceMode: 'SAMPLE_15S',
      );
    }
    if (simulateStalePredatorWhenOffline) {
      return const AiStatus(
        cameraId: 'CAM-01',
        status: 'OFFLINE',
        sourceConnected: false,
        inferenceStatus: 'STOPPED',
        fps: 0,
        width: 1280,
        height: 720,
        modelVersion: 'best',
        trackerType: 'bytetrack',
        processedFrames: 100,
        sourceMode: 'SAMPLE_15S',
      );
    }
    throw const ApiError(
      message: 'Not found',
      statusCode: 404,
      code: 'NOT_FOUND',
    );
  }

  @override
  Future<BirdCounts> getLatestBirdCounts(String cameraId) async =>
      const BirdCounts(
        cameraId: 'CAM-01',
        entryCount: 99,
        exitCount: 50,
        netChange: 49,
      );

  @override
  Future<DetectionFrame> getLatestDetections(String cameraId) async =>
      DetectionFrame(
        cameraId: 'CAM-01',
        frameId: 120,
        frameWidth: 1280,
        frameHeight: 720,
        detections: (simulatePredatorOnline || simulateStalePredatorWhenOffline)
            ? const [
                DetectionItem(
                  objectClass: 'rat',
                  confidence: 0.85,
                  bbox: BoundingBox(x1: 10, y1: 10, x2: 100, y2: 100),
                  trackId: 10001,
                ),
              ]
            : const [],
      );

  @override
  Future<Uint8List?> getCameraFrameJpeg(String cameraId) async => null;

  @override
  Future<void> startSession(String cameraId, String mode) async {}

  @override
  Future<void> stopSession(String cameraId) async {}

  @override
  Future<void> setCameraFilter(String cameraId, bool strict) async {}

  @override
  Future<void> uploadVideo(String cameraId, Uint8List mp4Bytes) async {
    uploadCalled = true;
  }

  @override
  Future<List<AiEvent>> getFarmAiEvents(String farmId, {int limit = 20}) async =>
      [
        AiEvent(
          eventId: 'evt_1',
          eventType: 'PREDATOR_DETECTED',
          cameraId: 'CAM-01',
          farmId: farmId,
          objectClass: 'rat',
          confidence: 0.82,
          detectedAt: DateTime.now().subtract(const Duration(minutes: 2)),
          sourceMode: 'SAMPLE_15S',
        ),
      ];
}

class _FakeSpeakerController extends ChangeNotifier
    implements ISpeakerController {
  final Map<SpeakerChannelId, SpeakerChannelState> _states = {
    SpeakerChannelId.call: const SpeakerChannelState(
      status: SpeakerPlaybackStatus.stopped,
      volume: 75,
    ),
    SpeakerChannelId.lullaby: const SpeakerChannelState(
      status: SpeakerPlaybackStatus.stopped,
      volume: 60,
    ),
  };

  @override
  String get mode => 'LOCAL_DEMO';

  @override
  SpeakerChannelState stateFor(SpeakerChannelId channelId) =>
      _states[channelId]!;

  @override
  Future<void> play(SpeakerChannelId channelId) async {
    _states[channelId] = _states[channelId]!.copyWith(
      status: SpeakerPlaybackStatus.playing,
    );
    notifyListeners();
  }

  @override
  Future<void> stop(SpeakerChannelId channelId) async {
    _states[channelId] = _states[channelId]!.copyWith(
      status: SpeakerPlaybackStatus.stopped,
    );
    notifyListeners();
  }

  @override
  Future<void> toggle(SpeakerChannelId channelId) =>
      _states[channelId]!.isPlaying ? stop(channelId) : play(channelId);

  @override
  Future<void> setVolume(SpeakerChannelId channelId, int volume) async {
    _states[channelId] = _states[channelId]!.copyWith(volume: volume);
    notifyListeners();
  }

  @override
  Future<void> stopAll() async {
    for (final id in SpeakerChannelId.values) {
      _states[id] = _states[id]!.copyWith(
        status: SpeakerPlaybackStatus.stopped,
      );
    }
    notifyListeners();
  }
}

void main() {
  test('ResolvedAiCameraView never exposes stale counts when OFFLINE or NONE', () {
    const staleCounts = BirdCounts(
      cameraId: 'CAM-01',
      entryCount: 42,
      exitCount: 20,
      netChange: 22,
    );
    const offlineStatus = AiStatus(
      cameraId: 'CAM-01',
      status: 'OFFLINE',
      sourceConnected: false,
      inferenceStatus: 'STOPPED',
      fps: 0,
      width: 1280,
      height: 720,
      modelVersion: 'best',
      trackerType: 'bytetrack',
      processedFrames: 100,
      sourceMode: 'SAMPLE_15S',
    );

    final offlineView = ResolvedAiCameraView.resolve(
      cameraId: 'CAM-01',
      sessionState: AiSessionState.active,
      status: offlineStatus,
      counts: staleCounts,
      detectionFrame: null,
    );
    expect(offlineView.running, isFalse);
    expect(offlineView.counts, isNull);
    expect(offlineView.sourceMode, 'OFFLINE');
  });

  test('SwiftletsViewModel validates MP4 extension and 64 MB limit before upload', () async {
    final repo = _FakeSwiftletsRepository();
    final vm = SwiftletsViewModel(repository: repo, enablePolling: false);
    await vm.initialize();

    await vm.uploadLocalVideo(fileName: 'clip.avi', bytes: Uint8List(10));
    expect(repo.uploadCalled, isFalse);
    expect(vm.uploadStatus.state, VideoUploadState.error);

    await vm.uploadLocalVideo(
      fileName: 'huge.mp4',
      bytes: Uint8List(AppConfig.maxUploadBytes + 1),
    );
    expect(repo.uploadCalled, isFalse);
    expect(vm.uploadStatus.state, VideoUploadState.error);

    vm.dispose();
  });

  testWidgets('Top bar bell shows +1 on predator detection and opens notifications sheet on tap', (tester) async {
    final apiClient = ApiClient(baseUrl: 'http://127.0.0.1:58000');
    final authVm = AuthViewModel(
      apiClient: apiClient,
      authRepository: _FakeAuthRepository(),
    );
    apiClient.setAuthToken('fake-jwt-token');
    await authVm.login(email: 'owner.a.demo@nestmate.dev', password: 'pw');

    final repo = _FakeSwiftletsRepository()..simulatePredatorOnline = true;
    final vm = SwiftletsViewModel(repository: repo, enablePolling: false);
    final speaker = _FakeSpeakerController();
    addTearDown(() {
      vm.dispose();
      speaker.dispose();
      authVm.dispose();
      apiClient.dispose();
    });

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light,
        home: SwiftletsScreen(
          authViewModel: authVm,
          viewModel: vm,
          speakerController: speaker,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Bell badge increments +1 when predator is detected
    expect(find.byKey(const Key('ai-notifications-badge')), findsOneWidget);
    expect(find.text('+1'), findsOneWidget);
    // AI events are collapsed into the bell, NOT rendered inline on main page
    expect(find.text('Sự kiện AI gần đây'), findsNothing);

    // Tap bell -> marks read (+1 disappears) and opens notifications sheet
    await tester.tap(find.byKey(const Key('ai-notifications-bell')));
    await tester.pumpAndSettle();

    expect(find.text('Thông báo AI & Thiên địch'), findsOneWidget);
    expect(find.text('CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN CHUỘT (RAT)'), findsOneWidget);
    expect(find.byKey(const Key('ai-notifications-badge')), findsNothing);
  });

  test('Offline camera with stale predator detections never triggers bell +1', () async {
    final repo = _FakeSwiftletsRepository()
      ..simulateStalePredatorWhenOffline = true;
    final vm = SwiftletsViewModel(repository: repo, enablePolling: false);
    await vm.initialize();

    expect(vm.aiView.running, isFalse);
    expect(vm.activePredatorAlert, isNull);
    expect(vm.unreadNotificationCount, 0);

    vm.dispose();
  });
}
