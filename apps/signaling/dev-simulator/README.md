# Dev-Only Ersthelfer-Simulator

Dieser Simulator ist **ausschließlich für die lokale Entwicklung** gedacht und ermöglicht das End-to-End-Testen des Control Centers im zweiten Browser-Tab – ganz ohne Handy oder Flutter-App.

## Abgrenzung von Production

- Liegt isoliert unter `apps/signaling/dev-simulator/`.
- Wird über `apps/signaling/.dockerignore` vollständig aus Production-Docker-Images ausgeschlossen.
- Die Route `/dev/simulator` ist in `signalingserver.ts` und `signalingserver.js` **standardmäßig deaktiviert** (`404`) und wird nur geladen, wenn `ENABLE_DEV_SIMULATOR=true` und `NODE_ENV !== "production"` gesetzt sind.

## Starten

```powershell
cd apps/signaling
npm run dev:simulator
```

Danach im Browser zwei Tabs öffnen:
1. Control Center: `http://localhost:4200` (eingeloggt am Dashboard / Einsatz)
2. Dev-Simulator: `http://localhost:3000/dev/simulator`

Im Simulator **„Notruf starten“** klicken, im Control Center den Alarm annehmen und anschließend Maßnahmen senden, im Simulator **„Am Handy: Weiter / Erledigt“** oder im Control Center **„Zurück / Weiter“** testen.

*(Hinweis: Für vollständiges WebRTC-Video sollte auch das Backend für `/api/turn/credentials` auf Port 5001 laufen; Alarm, GPS-Updates und Maßnahmen-Synchronisation funktionieren auch allein über den Signaling-Server.)*
