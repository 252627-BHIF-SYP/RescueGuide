const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const isDevSimulatorEnabled =
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_DEV_SIMULATOR === "true";
const simulatorHtmlPath = path.join(__dirname, "dev-simulator", "simulator.html");

if (isDevSimulatorEnabled && fs.existsSync(simulatorHtmlPath)) {
    app.get("/dev/simulator", (_req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        res.sendFile(simulatorHtmlPath);
    });
}
const io = new Server(server, {
    cors: { origin: true, methods: ["GET", "POST"] },
});

// Simple registry: userId -> socket.id
const registry = new Map();

io.on("connection", (socket) => {
    console.log("Client connected", socket.id);

    socket.on("register", (userId) => {
        console.log(`Register ${userId} -> ${socket.id}`);
        registry.set(userId, socket.id);
        socket.data = socket.data || {};
        socket.data.userId = userId;
    });

    socket.on("call-request", (payload) => {
        const targetSocketId = registry.get(payload.to);
        if (targetSocketId) {
            io.to(targetSocketId).emit("incoming-call", { from: payload.from, metadata: payload.metadata });
            console.log(`Call request from ${payload.from} to ${payload.to}`);
        } else {
            io.to(socket.id).emit("call-failed", { reason: "target-unreachable" });
            console.log(`Call failed: target ${payload.to} unreachable`);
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
        const target = registry.get(payload.to);
        if (target) io.to(target).emit("ice-candidate", { from: payload.from, candidate: payload.candidate });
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

    socket.on("instruction-plan", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-plan", {
                from: payload.from,
                plan: payload.plan,
            });
        }
    });

    socket.on("instruction-queue", (payload) => {
        const target = registry.get(payload.to);
        if (target) {
            io.to(target).emit("instruction-queue", {
                from: payload.from,
                items: payload.items,
            });
        }
    });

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
        const userId = socket.data && socket.data.userId;
        if (userId) {
            if (registry.get(userId) === socket.id) {
                registry.delete(userId);
                console.log(`User ${userId} disconnected`);
            }
        } else {
            console.log(`Socket ${socket.id} disconnected`);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Signaling server listening on ${PORT}`);
    if (isDevSimulatorEnabled && fs.existsSync(simulatorHtmlPath)) {
        console.log(`Dev simulator (dev only): http://localhost:${PORT}/dev/simulator`);
    }
});
