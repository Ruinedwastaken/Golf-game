const socket = io();

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// UI Dom Nodes
const lobbyContainer = document.getElementById('lobby-container');
const joinBtn = document.getElementById('join-btn');
const startBtn = document.getElementById('start-btn');
const lobbyList = document.getElementById('lobby-list');
const uiOverlay = document.getElementById('ui-overlay');
const playerScoreContainer = document.getElementById('player-score-container');

// Engine Configuration Matrix
const BASE_WIDTH = 800;
const BASE_HEIGHT = 600;
let scaleFactor = 1;

const HOLE = { x: 700, y: 300, radius: 12 };
const FRICTION = 0.985;
const BALL_RADIUS = 7;

let gameState = { players: [], activeTurnIndex: 0, status: 'lobby' };
let localPlayerId = null;

// Hitting System Variables
let isAiming = false;
let aimAngle = 0;
let powerMeter = 0;
let powerDirection = 1; // 1 = expanding power, -1 = collapsing power
let powerSpeed = 0.03;  // Frequency rate of oscillation indicator acceleration

// Viewport Scaling Implementation for Cross-Platform Desktop/Mobile Support
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    
    // Scale tracking matrix to evaluate spatial relations uniformly regardless of absolute pixel device width
    const scaleX = canvas.width / BASE_WIDTH;
    const scaleY = canvas.height / BASE_HEIGHT;
    scaleFactor = Math.min(scaleX, scaleY);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Initial Event Bindings
joinBtn.addEventListener('click', () => {
    const username = document.getElementById('username-input').value;
    const color = document.getElementById('color-input').value;
    
    socket.emit('joinRoom', { username, color, roomId: 'default-room' });
    joinBtn.style.display = 'none';
});

startBtn.addEventListener('click', () => {
    socket.emit('startGame');
});

// Real-Time System Synch Listeners
socket.on('connect', () => { localPlayerId = socket.id; });

socket.on('roomUpdated', (room) => {
    gameState = room;
    lobbyList.innerHTML = '<strong>Connected Golfers:</strong><br>';
    room.players.forEach((p, idx) => {
        lobbyList.innerHTML += `<div><span style="color:${p.color}">●</span> ${p.username} ${idx === 0 ? '(Host)' : ''}</div>`;
    });
    
    if (room.players[0].id === localPlayerId) {
        startBtn.style.display = 'block';
    }
});

socket.on('gameStarted', (room) => {
    gameState = room;
    lobbyContainer.style.display = 'none';
    uiOverlay.style.display = 'block';
    updateScoreboard();
});

socket.on('turnAdvanced', (data) => {
    gameState.activeTurnIndex = data.activeTurnIndex;
    gameState.players = data.players;
    updateScoreboard();
});

socket.on('strokeExecuted', ({ playerId, forceX, forceY }) => {
    const targetBall = gameState.players.find(p => p.id === playerId);
    if (targetBall) {
        targetBall.vx = forceX;
        targetBall.vy = forceY;
        targetBall.isMoving = true;
    }
});

socket.on('gameFinished', (room) => {
    gameState = room;
    alert("Tournament round finished! Returning to clubhouse lobby.");
    lobbyContainer.style.display = 'block';
    uiOverlay.style.display = 'none';
    startBtn.style.display = room.players[0].id === localPlayerId ? 'block' : 'none';
    joinBtn.style.display = 'none';
});

function updateScoreboard() {
    playerScoreContainer.innerHTML = '';
    gameState.players.forEach((p, idx) => {
        const isActive = idx === gameState.activeTurnIndex;
        playerScoreContainer.innerHTML += `
            <div class="player-tag ${isActive ? 'active-turn' : ''}">
                <span class="color-dot" style="background:${p.color}"></span>
                ${p.username}: ${p.strokes} strokes ${p.isBallInHole ? '⛳️ (Sunk)' : ''}
            </div>`;
    });
}

// Unified Interaction Handlers (Desktop Mouse + Mobile Native Touch Event Support)
function handleActionStart(e) {
    if (gameState.status !== 'playing') return;
    const activePlayer = gameState.players[gameState.activeTurnIndex];
    if (!activePlayer || activePlayer.id !== localPlayerId || activePlayer.isMoving || activePlayer.isBallInHole) return;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    // Project coordinates safely across structural scale offsets
    const rect = canvas.getBoundingClientRect();
    const offsetX = (canvas.width - BASE_WIDTH * scaleFactor) / 2;
    const offsetY = (canvas.height - BASE_HEIGHT * scaleFactor) / 2;
    
    const targetCanvasX = (clientX - rect.left - offsetX) / scaleFactor;
    const targetCanvasY = (clientY - rect.top - offsetY) / scaleFactor;

    // Calculate angular vector offset between local coordinates and target click locus
    aimAngle = Math.atan2(targetCanvasY - activePlayer.y, targetCanvasX - activePlayer.x);
    isAiming = true;
    powerMeter = 0;
    powerDirection = 1;
}

function handleActionEnd() {
    if (!isAiming) return;
    isAiming = false;

    // Calculate total scalar impulse force magnitude
    const totalMaxForce = 22;
    const appliedStrokeForce = powerMeter * totalMaxForce;

    const forceX = Math.cos(aimAngle) * appliedStrokeForce;
    const forceY = Math.sin(aimAngle) * appliedStrokeForce;

    socket.emit('executeStroke', { forceX, forceY });
}

window.addEventListener('mousedown', handleActionStart);
window.addEventListener('mouseup', handleActionEnd);
window.addEventListener('touchstart', handleActionStart, { passive: true });
window.addEventListener('touchend', handleActionEnd);

// Main Engine Simulation Pipeline Loop
function gameLoop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Context positioning matrix safety wrap
    ctx.save();
    const offsetX = (canvas.width - BASE_WIDTH * scaleFactor) / 2;
    const offsetY = (canvas.height - BASE_HEIGHT * scaleFactor) / 2;
    ctx.translate(offsetX, offsetY);
    ctx.scale(scaleFactor, scaleFactor);

    // Draw Map Constraints
    ctx.fillStyle = '#2ecc71'; 
    ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);

    // Draw Fairway Target Hole Rim
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(HOLE.x, HOLE.y, HOLE.radius, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw Flagstick Indicator Pin
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(HOLE.x, HOLE.y); ctx.lineTo(HOLE.x, HOLE.y - 25); ctx.stroke();
    ctx.fillStyle = '#e74c3c';
    ctx.beginPath();
    ctx.moveTo(HOLE.x, HOLE.y - 25); ctx.lineTo(HOLE.x + 12, HOLE.y - 19); ctx.lineTo(HOLE.x, HOLE.y - 13);
    ctx.fill();

    if (gameState.status === 'playing') {
        // Run physics and updates
        gameState.players.forEach((player) => {
            if (player.isBallInHole) return;

            // Handle Active Ball Displacement Physics
            if (player.vx !== undefined && player.isMoving) {
                player.x += player.vx;
                player.y += player.vy;
                player.vx *= FRICTION;
                player.vy *= FRICTION;

                // Simple Map Bound Collisions
                if (player.x < BALL_RADIUS || player.x > BASE_WIDTH - BALL_RADIUS) player.vx *= -1;
                if (player.y < BALL_RADIUS || player.y > BASE_HEIGHT - BALL_RADIUS) player.vy *= -1;

                // Check distance from current ball to target location hole radius
                const dx = player.x - HOLE.x;
                const dy = player.y - HOLE.y;
                const linearSeparationDistance = Math.hypot(dx, dy);

                if (linearSeparationDistance < HOLE.radius) {
                    // Ball captured! Sunk state reached.
                    player.vx = 0; player.vy = 0;
                    player.isMoving = false;
                    player.isBallInHole = true;

                    if (player.id === localPlayerId) {
                        socket.emit('syncBallStatus', { x: player.x, y: player.y, isBallInHole: true });
                    }
                } else if (Math.hypot(player.vx, player.vy) < 0.08) {
                    // Motion velocity below cutoff delta threshold; declare ball at rest
                    player.vx = 0; player.vy = 0;
                    player.isMoving = false;

                    if (player.id === localPlayerId) {
                        socket.emit('syncBallStatus', { x: player.x, y: player.y, isBallInHole: false });
                    }
                }
            }

            // Draw current player's ball
            ctx.fillStyle = player.color;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(player.x, player.y, BALL_RADIUS, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Render text indicators directly above active local ball units
            ctx.fillStyle = 'rgba(255,255,255,0.8)';
            ctx.font = '10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(player.username, player.x, player.y - 12);
        });

        // Run the power meter calculations if aiming
        const activePlayer = gameState.players[gameState.activeTurnIndex];
        if (isAiming && activePlayer && activePlayer.id === localPlayerId) {
            // Run linear cyclical calculation frequency oscillation
            powerMeter += powerSpeed * powerDirection;
            if (powerMeter >= 1) { powerMeter = 1; powerDirection = -1; }
            if (powerMeter <= 0) { powerMeter = 0; powerDirection = 1; }

            // Visual Guidance Reticle Line
            const maxAimLineDistance = 120;
            const targetLineDistance = 30 + (powerMeter * maxAimLineDistance);
            const aimPointX = activePlayer.x + Math.cos(aimAngle) * targetLineDistance;
            const aimPointY = activePlayer.y + Math.sin(aimAngle) * targetLineDistance;

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(activePlayer.x, activePlayer.y); ctx.lineTo(aimPointX, aimPointY); ctx.stroke();
            ctx.setLineDash([]); // Reset line style dashboard state

            // HUD UI Layout Power Bar Overlay Frame
            const barW = 100; const barH = 12;
            const barX = activePlayer.x - barW / 2;
            const barY = activePlayer.y + 18;
            
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fillRect(barX, barY, barW, barH);
            
            ctx.fillStyle = `hsl(${120 - (powerMeter * 120)}, 85%, 50%)`; // Interpolate hue color metric shifts (Green down to Red)
            ctx.fillRect(barX + 2, barY + 2, (barW - 4) * powerMeter, barH - 4);
        }
    }

    ctx.restore();
    requestAnimationFrame(gameLoop);
}

// Start local request loops
requestAnimationFrame(gameLoop);