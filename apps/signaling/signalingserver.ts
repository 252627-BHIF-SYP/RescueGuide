const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const SERVER_IP = "192.168.6.10";
const LAPTOP_IP = "192.168.178.73";

const io = new Server(server, {
    cors: {
        origin: true,
        methods: ["GET", "POST"],
        credentials: true,
    },
});

const registry = new Map();

io.on("connection", (socket) => {
    console.log("Client verbunden:", socket.id);

    socket.on("register", (userId) => {
        console.log(`Registrierung: ${userId} -> ${socket.id}`);
        registry.set(userId, socket.id);
        socket.data.userId = userId;
    });

    socket.on("call-request", (payload) => {
        const targetSocketId = registry.get(payload.to);
        if (targetSocketId) {
            io.to(targetSocketId).emit("incoming-call", { from: payload.from, metadata: payload.metadata });
            console.log(`Anrufanfrage von ${payload.from} an ${payload.to}`);
        } else {
            io.to(socket.id).emit("call-failed", { reason: "target-unreachable" });
            console.log(`Anruf fehlgeschlagen: Ziel ${payload.to} nicht erreichbar`);
        }
    });

    socket.on("call-offer", (payload) => {
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("call-offer", { from: payload.from, sdp: payload.sdp });
    });

    socket.on("call-answer", (payload) => {
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("call-answer", { from: payload.from, sdp: payload.sdp });
    });

    socket.on("ice-candidate", (payload) => {
        console.log(`\n🧊 [SERVER] ICE Candidate empfangen!`);
        console.log(`   Von: ${payload.from}`);
        console.log(`   An:  ${payload.to}`);

        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("ice-candidate", { from: payload.from, candidate: payload.candidate });
            console.log(`   ✅ Weitergeleitet an Socket-ID: ${target}`);
        } else {
            console.log(`   ❌ FEHLER: Ziel '${payload.to}' ist nicht registriert!`);
            // Lass uns mal schauen, wer überhaupt registriert ist:
            console.log(`   Aktuelle Registry:`, Array.from(registry.keys()));
        }
    });

    socket.on("location-update", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("location-update", {
                from: payload.from,
                location: payload.location,
            });
        }
    });

    socket.on("location-update", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("location-update", {
                from: payload.from,
                location: payload.location,
            });
        }
    });

    // Live-Warteschlange: Leitstelle -> Ersthelfer (aktueller Stand aller offenen Schritte)
    socket.on("instruction-queue", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-queue", {
                from: payload.from,
                items: payload.items,
            });
        }
    });

    // Ersthelfer fordert den aktuellen Warteschlangen-Stand an (z. B. nach Verbindungsaufbau)
    socket.on("instruction-sync-request", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-sync-request", { from: payload.from });
        }
    });

    socket.on("instruction-progress", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-progress", {
                from: payload.from,
                progress: payload.progress,
            });
        }
    });

    socket.on("instruction-next", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-next", { from: payload.from });
        }
    });

    socket.on("instruction-previous", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-previous", { from: payload.from });
        }
    });

    socket.on("call-rejected", (payload) => {
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("call-rejected", { from: payload.from, reason: payload.reason });
    });

    socket.on("call-accepted", (payload) => {
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("call-accepted", { from: payload.from });
    });

    socket.on("call-end", (payload) => {
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("call-end", { from: payload.from, reason: payload.reason });
    });

    socket.on("disconnect", () => {
        const userId = socket.data.userId;
        if (userId) {
            if (registry.get(userId) === socket.id) {
                registry.delete(userId);
                console.log(`User ${userId} getrennt`);
            }
        } else {
            console.log(`Socket ${socket.id} getrennt`);
        }
    });
});

const PORT = 3000;
server.listen(PORT, "0.0.0.0", () => {
    console.log(`Signaling server läuft auf:`);
    console.log(`- Local:   http://localhost:${PORT}`);
    console.log(`- Network: http://${SERVER_IP}:${PORT}`);
});
