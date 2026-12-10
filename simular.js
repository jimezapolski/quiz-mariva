/*
 * Simula jugadores para probar la carga.
 *   npm run simular -- 300                 → 300 jugadores contra http://localhost:3000
 *   npm run simular -- 300 https://mi-url  → contra otra URL
 * Cada bot responde al azar (60% de acierto) con una demora aleatoria.
 */
const { io } = require('socket.io-client');
const N = Number(process.argv[2]) || 300;
const URL = process.argv[3] || 'http://localhost:3000';
const NAMES = ['Sofi', 'Juan', 'Caro', 'Nico', 'Lu', 'Mati', 'Vale', 'Fede', 'Agus', 'Flor', 'Tomi', 'Meli', 'Santi', 'Pau', 'Gonza', 'Cami'];

let joined = 0, answered = 0, errors = 0;
for (let i = 0; i < N; i++) {
  setTimeout(() => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    let lastQ = -1;
    s.on('connect', () => s.emit('player:join', { name: `${NAMES[i % NAMES.length]} ${i + 1}` }, r => { if (r && r.ok) joined++; else errors++; }));
    s.on('state', st => {
      if (st.phase === 'intro' || st.phase === 'lobby') lastQ = -1;
      if (st.phase === 'question' && st.answered == null && lastQ !== st.qIndex) {
        lastQ = st.qIndex;
        const q = st.question;
        const delay = Math.random() * Math.min(q.time * 1000 * .9, 12000);
        setTimeout(() => {
          const choice = Math.random() < .6 ? null : Math.floor(Math.random() * q.options.length);
          // el bot no conoce la respuesta: "acierta" eligiendo 0 o al azar
          s.emit('player:answer', { qIndex: st.qIndex, choice: choice ?? 0 }, r => { if (r && r.ok) answered++; });
        }, delay);
      }
    });
    s.on('connect_error', () => errors++);
  }, i * 15);
}
setInterval(() => console.log(`conectados ${joined}/${N} · respuestas ${answered} · errores ${errors}`), 2000);
