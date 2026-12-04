import 'dart:convert';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;
import 'dart:developer';
import 'dart:io';

class WebRTCService {
  IO.Socket? socket;
  RTCPeerConnection? _peerConnection;
  MediaStream? localStream;
  final List<RTCIceCandidate> _pendingIceCandidates = [];
  bool _isRemoteDescriptionSet = false;
  RTCVideoRenderer localRenderer = RTCVideoRenderer();
  RTCVideoRenderer remoteRenderer = RTCVideoRenderer();

  bool isMicOn = true;
  bool isCameraOn = true;
  bool isFrontCamera = false;
  bool isTorchOn = false;

  final String selfId = 'mobile-user-${DateTime.now().millisecondsSinceEpoch}';
  final String targetId = 'controlcenter';

  Function(String)? onCallFailed;
  Function()? onCallEnd;
  Function()? onCallAccepted;
  Function(List<Map<String, dynamic>>)? onInstructionQueueReceived;
  Function()? onInstructionNextRequested;
  Function()? onInstructionPreviousRequested;

  Map<String, dynamic>? _currentLocation;
  late String _serverUrl;

  void setLocation(double lat, double lng, String address) {
    _currentLocation = {'latitude': lat, 'longitude': lng, 'address': address};
    // Wenn der Socket bereits verbunden ist, senden wir ein Update
    if (socket != null && socket!.connected) {
      socket!.emit('location-update', {
        'from': selfId,
        'to': targetId,
        'location': _currentLocation,
      });
    }
  }

  Future<void> init(String serverUrl) async {
    _serverUrl = serverUrl;
    await localRenderer.initialize();
    await remoteRenderer.initialize();

    await _prepareLocalMedia();

    print('-----------------------------------------');
    print('RESCUE GUIDE - WebRTC INFO');
    print('MEINE ID: $selfId');
    print('ZIEL  ID: $targetId');
    print('-----------------------------------------');

    socket = IO.io(serverUrl, <String, dynamic>{
      'transports': ['websocket'],
      'autoConnect': false,
      'forceNew': true,
      'multiplex': false,
    });

    socket!.onAny((event, data) {
      log('SOCKET-DEBUG: Event [$event] empfangen');
    });

    socket!.onConnect((_) {
      print('SUCCESS: Verbunden mit Signaling Server');
      socket!.emit('register', selfId);
      _startCall();
    });
    socket!.on('connect_error', (error) {
      onCallFailed?.call('Signaling-Server nicht erreichbar: $error');
    });

    // WICHTIG: Das Controlcenter sendet "call-accepted"
    socket!.on('call-accepted', (data) {
      print('INFO: Event [call-accepted] erhalten -> Transition');
      onCallAccepted?.call();
    });

    socket!.on('call-answer', (data) async {
      print('INFO: Event [call-answer] (SDP) erhalten');
      if (_peerConnection != null && data['sdp'] != null) {
        var answer = RTCSessionDescription(
          data['sdp']['sdp'],
          data['sdp']['type'],
        );
        await _peerConnection!.setRemoteDescription(answer);
        _isRemoteDescriptionSet = true;
        for (final candidate in _pendingIceCandidates) {
          await _peerConnection!.addCandidate(candidate);
        }
        _pendingIceCandidates.clear();
      }
      onCallAccepted?.call(); // Sicherheitshalber auch hier triggern
    });

    socket!.on('ice-candidate', (data) {
      if (_peerConnection != null && data['candidate'] != null) {
        var candidate = RTCIceCandidate(
          data['candidate']['candidate'],
          data['candidate']['sdpMid'],
          data['candidate']['sdpMLineIndex'],
        );
        if (_isRemoteDescriptionSet) {
          _peerConnection!.addCandidate(candidate);
        } else {
          _pendingIceCandidates.add(candidate);
        }
      }
    });

    socket!.on(
      'call-failed',
      (data) => onCallFailed?.call(data['reason'] ?? 'Fehler'),
    );
    socket!.on('call-end', (_) {
      print('INFO: Event [call-end] erhalten -> Beende Anruf');
      onCallEnd?.call();
    });
    socket!.on(
      'call-rejected',
      (data) => onCallFailed?.call(data['reason'] ?? 'Abgelehnt'),
    );
    // Live-Warteschlange: aktueller Stand aller offenen Schritte von der Leitstelle
    socket!.on('instruction-queue', (data) {
      final items = data is Map ? data['items'] : null;
      if (items is List) {
        onInstructionQueueReceived?.call(
          items
              .whereType<Map>()
              .map((item) => Map<String, dynamic>.from(item))
              .toList(),
        );
      }
    });
    socket!.on('instruction-next', (_) {
      onInstructionNextRequested?.call();
    });
    socket!.on('instruction-previous', (_) {
      onInstructionPreviousRequested?.call();
    });

    socket!.connect();
  }

  Future<void> _prepareLocalMedia() async {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        'audio': true,
        'video': {'facingMode': isFrontCamera ? 'user' : 'environment'},
      });
      localRenderer.srcObject = localStream;
    } catch (e) {
      print('ERROR: Kamera-Fehler: $e');
    }
  }

  void toggleMic() {
    if (localStream != null) {
      isMicOn = !isMicOn;
      localStream!.getAudioTracks().forEach((track) => track.enabled = isMicOn);
    }
  }

  void toggleCamera() {
    if (localStream != null) {
      isCameraOn = !isCameraOn;
      localStream!.getVideoTracks().forEach(
        (track) => track.enabled = isCameraOn,
      );
    }
  }

  Future<void> switchCamera() async {
    if (localStream != null) {
      isFrontCamera = !isFrontCamera;
      final videoTrack = localStream!.getVideoTracks().first;
      await Helper.switchCamera(videoTrack);
      isTorchOn = false;
    }
  }

  Future<void> toggleTorch() async {
    if (localStream != null && !isFrontCamera) {
      try {
        isTorchOn = !isTorchOn;
        final videoTrack = localStream!.getVideoTracks().first;
        await videoTrack.setTorch(isTorchOn);
      } catch (e) {
        log('Torch-Error: $e');
      }
    }
  }

  Future<void> _startCall() async {
    try {
      if (_peerConnection != null) return;
      _peerConnection = await _createPeerConnection();

      // Tracks hinzufügen BEVOR das Offer erstellt wird
      if (localStream != null) {
        for (var track in localStream!.getTracks()) {
          print('INFO: Füge Track hinzu: ${track.kind}');
          await _peerConnection!.addTrack(track, localStream!);
        }
      }

      // Warten bis Tracks stabil sind
      RTCSessionDescription offer = await _peerConnection!.createOffer({
        'offerToReceiveAudio': true,
        'offerToReceiveVideo': true,
      });
      await _peerConnection!.setLocalDescription(offer);

      print('INFO: Sende call-request und call-offer');
      socket!.emit('call-request', {
        'from': selfId,
        'to': targetId,
        'metadata': {'type': 'emergency', 'location': _currentLocation},
      });
      socket!.emit('call-offer', {
        'from': selfId,
        'to': targetId,
        'sdp': offer.toMap(),
      });
    } catch (e) {
      print('ERROR in _startCall: $e');
      onCallFailed?.call(e.toString());
    }
  }

  Future<RTCPeerConnection> _createPeerConnection() async {
    final turnIceServers = await _fetchTurnIceServers();
    Map<String, dynamic> configuration = {
      'iceServers': [
        {'urls': 'stun:stun.l.google.com:19302'},
        {'urls': 'stun:stun1.l.google.com:19302'},
        ...turnIceServers,
      ],
      'sdpSemantics': 'unified-plan',
    };

    RTCPeerConnection pc = await createPeerConnection(configuration);

    pc.onIceConnectionState = (state) {
      print('>>> ICE Connection State: $state');
    };

    pc.onIceCandidate = (candidate) {
      socket!.emit('ice-candidate', {
        'from': selfId,
        'to': targetId,
        'candidate': candidate.toMap(),
      });
    };

    pc.onTrack = (event) {
      if (event.streams.isNotEmpty) remoteRenderer.srcObject = event.streams[0];
    };

    return pc;
  }

  Future<List<Map<String, dynamic>>> _fetchTurnIceServers() async {
    final signalingUri = Uri.parse(_serverUrl);
    final credentialsUri = signalingUri.replace(
      port: 5001,
      path: '/api/turn/credentials',
      query: null,
      fragment: null,
    );
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);

    try {
      final request = await client.getUrl(credentialsUri);
      final response = await request.close();
      if (response.statusCode != HttpStatus.ok) {
        throw HttpException(
          'TURN credentials request failed with status ${response.statusCode}',
          uri: credentialsUri,
        );
      }

      final responseBody = await response.transform(utf8.decoder).join();
      final payload = jsonDecode(responseBody) as Map<String, dynamic>;
      return List<Map<String, dynamic>>.from(payload['iceServers'] as List);
    } finally {
      client.close(force: true);
    }
  }

  /// Fordert den aktuellen Warteschlangen-Stand bei der Leitstelle an.
  void requestInstructionSync() {
    if (socket == null || !socket!.connected) return;
    socket!.emit('instruction-sync-request', {'from': selfId, 'to': targetId});
  }

  void sendInstructionProgress(Map<String, dynamic> progress) {
    if (socket == null || !socket!.connected) return;
    socket!.emit('instruction-progress', {
      'from': selfId,
      'to': targetId,
      'progress': progress,
    });
  }

  void dispose() {
    print('INFO: WebRTC Service Ressourcen werden freigegeben');
    localStream?.getTracks().forEach((track) {
      track.stop();
    });
    localStream?.dispose();
    localStream = null;
    _peerConnection?.close();
    _peerConnection = null;
    _pendingIceCandidates.clear();
    _isRemoteDescriptionSet = false;
    localRenderer.srcObject = null;
    remoteRenderer.srcObject = null;
    socket?.disconnect();
    socket = null;
  }
}
