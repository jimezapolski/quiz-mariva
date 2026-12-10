# Quiz en vivo · Fiesta de Fin de Año Mariva

## Arrancar
Doble click en **`iniciar-quiz.bat`**. Levanta el servidor y abre la pantalla del juego.

| Qué | Dirección | Quién |
|---|---|---|
| Jugadores (celular) | la que aparece en la pantalla / QR | los ~300 invitados |
| Pantalla del juego | `http://localhost:3000/pantalla` | proyector, la maneja quien conduce |
| Admin de preguntas | `http://localhost:3000/admin` | comunicación |

PIN por defecto: **`mariva2026`**. Para cambiarlo, antes de arrancar: `set ADMIN_PIN=otroPin` (o variable de entorno en el hosting).

## Cómo se juega
1. Los invitados escanean el QR y ponen su nombre.
2. En la pantalla: **Espacio** (o el botón) avanza: Comenzar → pregunta (4 s para leer) → opciones con cuenta regresiva → se revela la respuesta (automático cuando responden todos o se acaba el tiempo) → podio (top 3 + puestos 4 a 8) → siguiente pregunta… → **Ganadores**.
3. Puntaje: respuesta correcta = 1000 pts si es instantánea, baja hasta 500 al final del tiempo. Incorrecta = 0. Desempate: más aciertos y menor tiempo total.
4. Atajos en pantalla: `F` pantalla completa, `H` atenuar controles. Menú `⋯`: reiniciar.
5. Si a alguien se le bloquea el celular o se le corta, vuelve a entrar al link y sigue con su puntaje.
6. Si el servidor se reinicia a mitad del juego, retoma desde el último podio.

## Red: lo importante para 300 personas
El servidor corre en esta PC. Los celulares tienen que poder llegar a ella:
- **Opción A – Wi‑Fi del salón**: PC y celulares en la misma red. Windows va a pedir permiso de firewall la primera vez: aceptá *redes privadas*. Muchas redes de salones aíslan los dispositivos entre sí; probarlo antes.
- **Opción B – Internet (recomendada)**: publicar la app en un hosting Node (Render, Railway, etc.) o exponerla con un túnel (por ejemplo `cloudflared tunnel --url http://localhost:3000`) y arrancar con `set PUBLIC_URL=https://la-url-publica` para que el QR apunte ahí. Así los invitados pueden jugar con datos móviles.

## Probar con carga
Con el servidor andando, en otra terminal: `npm run simular -- 300` conecta 300 jugadores falsos que responden solos.
Al terminar la prueba: menú `⋯` → *Reiniciar todo*.

## Archivos
- `data/questions.json` — preguntas (backup: copiá este archivo y la carpeta `data/uploads`).
- `public/` — pantallas (`play.html`, `host.html`, `admin.html`), estilos y logos.
- `server.js` — servidor en tiempo real.
