# Game Hub 🎮

**Game Hub** es un centro de juegos de mesa **multijugador en tiempo real** para dos personas, jugable directamente desde el navegador. No requiere instalación ni registro: el anfitrión crea una sala, comparte un código de 5 letras y su amigo se une para jugar.

Incluye cuatro juegos:

| Juego | Tablero | Objetivo |
|-------|---------|----------|
| **Connect X** | 7 × 6 | Alinear 4 fichas en línea (horizontal, vertical o diagonal). |
| **Quoridor** | 9 × 9 | Llevar tu peón al lado opuesto colocando muros para bloquear al rival (10 muros por jugador). |
| **Damas** | 8 × 8 | Capturar todas las fichas rivales (o dejarlo sin movimientos). Captura obligatoria, multi-salto y coronación. |
| **Batalla Naval** | 10 × 10 | Colocar tu flota en secreto y hundir todos los barcos del rival antes de que hunda los tuyos. |

Está escrito en **JavaScript vanilla** (sin frameworks) en el cliente y **Node.js + WebSocket** (`ws`) en el servidor.

---

## ✨ Características

- 🕹️ Cuatro juegos completos: Connect X, Quoridor, Damas y Batalla Naval.
- 🔗 Emparejamiento por **código de sala** (sin cuentas ni bases de datos).
- ⚡ Comunicación en tiempo real por **WebSocket**.
- 📱 Diseño **responsive** para escritorio y móvil.
- 🔁 Reconexión automática y detección de rival caído (heartbeat).
- 🪶 Cero dependencias en el cliente; una sola dependencia en el servidor (`ws`).

---

## 🚀 Puesta en marcha

Requisitos: **Node.js ≥ 18**.

```bash
# 1. Instalar dependencias
npm install

# 2. Arrancar el servidor
npm start

# 3. Abrir en el navegador
#    http://localhost:3000
```

El servidor usa el puerto `3000` por defecto, o el valor de la variable de entorno `PORT` (útil en hosting como Railway o Render).

Para jugar: uno de los dos crea la sala y copia su código; el otro lo escribe en "Unirse" y pulsa **Conectar**. El anfitrión elige el juego.

---

## 📁 Estructura del proyecto

```
Connect/
├── public/              # Cliente (se sirve estáticamente)
│   ├── index.html       # Lobby + pantallas de los juegos
│   ├── styles.css       # Estilos (responsive)
│   ├── app.js           # Capa genérica: red WebSocket, lobby y enrutado
│   ├── game-connect.js  # Lógica y render de Connect X
│   ├── game-quoridor.js # Lógica y render de Quoridor
│   ├── game-damas.js    # Lógica y render de Damas
│   └── game-naval.js    # Lógica y render de Batalla Naval
├── server.js            # Servidor HTTP estático + relay WebSocket
├── package.json
└── LICENSE
```

### Arquitectura

El servidor **no conoce las reglas de los juegos**: solo empareja a los jugadores por código de sala y **reenvía** (relay) los mensajes de uno al otro. Toda la lógica de cada juego vive en el cliente.

Cada juego se registra en la capa genérica mediante `CX.registerGame({...})` y expone un contrato uniforme:

```js
{
  id:       'connect' | 'quoridor' | 'damas' | 'naval',
  screenId: 'connect-screen',      // <div class="screen"> a mostrar
  start({ isHost, localPlayer }),  // inicia y renderiza
  onData(msg),                     // recibe la acción del rival
  stop()                           // limpieza al volver al lobby
}
```

Esto permite **añadir nuevos juegos** sin tocar el servidor ni la capa de red: basta con crear un `game-<nombre>.js` que implemente el contrato y registrarlo.

#### Protocolo cliente ⇄ servidor

| Dirección | Mensaje | Descripción |
|-----------|---------|-------------|
| → | `{ t:'create', game }`      | Crea sala y solicita un código. |
| → | `{ t:'setgame', game }`     | El anfitrión cambia el juego elegido. |
| → | `{ t:'join', code }`        | El invitado entra a una sala. |
| → | `{ t:'msg', data }`         | Reenvía una acción de juego al rival. |
| → | `{ t:'leave' }`             | Sale de la sala. |
| ← | `{ t:'created', code }`     | Código de la sala recién creada. |
| ← | `{ t:'start', game, role }` | Ambos jugadores; arranca la partida. |
| ← | `{ t:'msg', data }`         | Acción de juego del rival. |
| ← | `{ t:'peer-left' }`         | El rival se fue o se cayó. |
| ← | `{ t:'error', reason }`     | `not-found` · `full` · `self`. |

---

## 🌐 Despliegue

Al ser un único proceso Node que sirve tanto los estáticos como el WebSocket, se despliega en cualquier PaaS que ejecute Node y exponga `PORT` (Railway, Render, Fly.io, etc.):

1. Sube el repositorio.
2. Comando de build: `npm install` — comando de arranque: `npm start`.
3. La plataforma inyecta `PORT` automáticamente.

---

## 📜 Licencia

Distribuido bajo la licencia **MIT**. Consulta el archivo [`LICENSE`](LICENSE) para más detalles.
