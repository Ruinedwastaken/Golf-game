const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Central Game State Memory Store
const rooms = {}; 

const HOLE_POSITION = { x: 700, y: 300, radius: 15 };
const START_POSITION = { x: 100, y: 300 };

io.on('connection', (socket) => {
    let currentRoomId = null;

    socket.on('joinRoom', ({ username, color, roomId }) => {
        const targetRoom = roomId || 'default-room';
        currentRoomId = targetRoom;
        
        socket.join(targetRoom);

        if (!rooms[targetRoom]) {
            rooms[targetRoom] = {
                id: targetRoom,
                players: [],
                activeTurnIndex: 0,
                status: 'lobby' // 'lobby' | 'playing'
            };
        }

        const player = {
            id: socket.id,
            username: username || `Golfer_${Math.floor(Math.random() * 1000)}`,
            color: color || '#FF5733',
            x: START_POSITION.x,
            y: START_POSITION.y,
            strokes: 0,
            isBallInHole: false
        };

        rooms[targetRoom].players.push(player);
        io.to(targetRoom).emit('roomUpdated', rooms[targetRoom]);
    });

    socket.on('startGame', () => {
        const room = rooms[currentRoomId];
        if (room && room.players[0].id === socket.id) { // Host can start
            room.status = 'playing';
            room.activeTurnIndex = 0;
            io.to(currentRoomId).emit('gameStarted', room);
        }
    });

    socket.on('executeStroke', ({ forceX, forceY }) => {
        const room = rooms[currentRoomId];
        if (!room || room.status !== 'playing') return;

        const activePlayer = room.players[room.activeTurnIndex];
        if (activePlayer.id !== socket.id) return; // Turn enforcement safety guard

        activePlayer.strokes++;
        
        // Broadcast stroke vector data to all clients to execute synchronous local animations
        io.to(currentRoomId).emit('strokeExecuted', {
            playerId: socket.id,
            forceX,
            forceY
        });
    });

    socket.on('syncBallStatus', ({ x, y, isBallInHole }) => {
        const room = rooms[currentRoomId];
        if (!room) return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;

        player.x = x;
        player.y = y;
        player.isBallInHole = isBallInHole;

        // Verify if turn sequence should transition forward
        const activePlayer = room.players[room.activeTurnIndex];
        if (activePlayer.id === socket.id) {
            advanceTurnOrder(room);
        }
    });

    socket.on('disconnect', () => {
        if (currentRoomId && rooms[currentRoomId]) {
            const room = rooms[currentRoomId];
            room.players = room.players.filter(p => p.id !== socket.id);
            
            if (room.players.length === 0) {
                delete rooms[currentRoomId];
            } else {
                if (room.activeTurnIndex >= room.players.length) {
                    room.activeTurnIndex = 0;
                }
                io.to(currentRoomId).emit('roomUpdated', room);
            }
        }
    });
});

function advanceTurnOrder(room) {
    const allFinished = room.players.every(p => p.isBallInHole);
    if (allFinished) {
        room.status = 'lobby';
        // Reset metrics for next sequence round
        room.players.forEach(p => {
            p.x = START_POSITION.x;
            p.y = START_POSITION.y;
            p.strokes = 0;
            p.isBallInHole = false;
        });
        io.to(room.id).emit('gameFinished', room);
        return;
    }

    // Advance index to the next active player who hasn't sunk their ball
    let passes = 0;
    do {
        room.activeTurnIndex = (room.activeTurnIndex + 1) % room.players.length;
        passes++;
    } while (room.players[room.activeTurnIndex].isBallInHole && passes < room.players.length);

    io.to(room.id).emit('turnAdvanced', {
        activeTurnIndex: room.activeTurnIndex,
        players: room.players
    });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`⛳️ Server executing on port ${PORT}`));