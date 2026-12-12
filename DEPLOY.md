# Highway Hero – Guía para publicar en Render

## Estructura del repositorio
```
highway-hero/
├─ app/index.js        (servidor v2.1: estaticos + senalizacion WebRTC; el juego ya no se simula aqui)
├─ public/
│   ├─ screen.html     <-- TU screen.html (no incluido aquí, copia el tuyo)
│   ├─ screen.js       (v3.17, modo local + rendimiento en movil)
│   ├─ game-engine.js  (la simulacion del juego, compartida entre servidor y pantalla)
│   ├─ phone.html
│   └─ phone.js
├─ package.json
├─ render.yaml
└─ .gitignore
```
Importante: si tu screen.html carga three.js desde un archivo local, cópialo también a `public/`.

## Pasos
1. Crea una cuenta en github.com y un repositorio nuevo (privado está bien).
2. Sube todo el contenido de esta carpeta (botón "Add file > Upload files"). No subas `node_modules`.
3. Crea una cuenta en render.com e inicia sesión con GitHub.
4. New + > Web Service > elige tu repositorio.
   - Build Command: `npm install`
   - Start Command: `node app/index.js`
   - Región: la más cercana a tus jugadores (para Brasil, normalmente Virginia/Ohio).
   - (Con render.yaml, usa "New + > Blueprint" y se configura solo.)
5. Espera el deploy. Render te da una URL `https://algo.onrender.com`.
6. En Environment agrega `PUBLIC_URL` = esa URL (así el QR del celular apunta a la dirección pública). Guarda y se reinicia.
7. Abre `https://algo.onrender.com/screen.html`: en computador aparece el QR; en celular/tablet aparecen los botones táctiles y JUGAR.

## Variables de entorno
| Variable | Para qué |
|---|---|
| PUBLIC_URL | URL pública usada en el QR |
| STATS_KEY | clave para ver estadísticas en `/stats?key=TU_CLAVE` |
| MAX_ROOMS | partidas simultáneas máximas (por defecto 150) |
| MAX_ROOMS_PER_IP | salas por conexión (por defecto 15) |

## Cosas a saber
- Plan gratis de Render: el servicio se duerme tras ~15 min sin visitas y tarda ~30–60 s en despertar. El plan de pago (~7 USD/mes) evita eso y da más CPU.
- Cada partida corre a 60 ticks/s en el servidor (~33 KB/s por jugador). El plan gratis aguanta pocos jugadores a la vez; si crece, sube de plan.
- Mover con inclinación del celular necesita HTTPS: Render ya lo da.
- Estadísticas: `/stats?key=...` (jugadores únicos, partidas, recurrentes, salas).
- Anuncios reales (AdSense, etc.) requieren dominio propio; se puede conectar después en Render > Custom Domains.

## Modo local (v3.15, diciembre 2026)

## Segunda ronda de rendimiento movil (v3.17, diciembre 2026)
- Dato real del telefono de Walter: 25 FPS en calidad MINIMA (sin sombras y 60% de resolucion): el relleno de pixeles no era el cuello de botella, el coste es de CPU (llamadas de dibujo). Bajar la resolucion solo emborronaba.
- Niveles tactiles nuevos (sacrificio en orden sombras -> densidad -> resolucion): COMPLETA solo a mano con Q (sombras 512 PCF); MEDIA es el inicio tactil, SIN sombras (los coches ya llevan sombra de contacto) y resolucion 100%; BAJA sin nubes y 90%; MINIMA sin nubes y 85% (piso, antes 60%). El gobernador tactil baja de nivel recien sobre 30 ms. Escritorio sin cambios.
- Mas fusion de piezas: arboles y marquesinas/autobus con color por vertice, nubes instanciadas (16 -> 6 llamadas), azoteas instanciadas (aires/antenas/luces en 3 llamadas), cono/charco/brillo de farolas escondidos de dia (opacidad 0).
- Topes de densidad en tactil (arboles 10, peatones 5, paradas 2, vallas 2, pasos 2): en partidas largas las llamadas ya no crecen. Escritorio conserva los topes anteriores.
- Los scripts llevan query de version (?v=3.17) para que el telefono no sirva codigo viejo de cache tras un despliegue. Al publicar una version nueva, subir el numero en screen.html/phone.html y en la cabecera de screen.js.

## Rendimiento en movil como pantalla (v3.16, diciembre 2026)
- En dispositivos tactiles el pixelRatio base es 1.0 (antes hasta 1.5x): el mayor ahorro de render; el telefono sigue viendose nitido. El escritorio ya era 1.0, no cambia.
- Los moviles arrancan en nivel de calidad 1 (sombras 1024, sin suavizar) en vez de COMPLETA; el gobernador sigue bajando si no llega a ~40 FPS y ahora vuelve a subir un nivel si sobra rendimiento (promedio < 16 ms sostenido), hasta el nivel inicial y solo si el nivel actual lo puso el gobernador (no un cambio manual con Q).
- Medido en Chromium headless: ~580 draw calls y ~33.000 triangulos por fotograma en una escena tipica (518 meshes; edificios 137, paradas 108, farolas 35, arboles 31). La simulacion es despreciable (~0,005 ms por tick; el acumulador local esta limitado a 3 pasos por fotograma, sin espiral). El pase de sombras cuesta ~la mitad del fotograma: en tactil el mapa de sombras es 512 (antes 1024) en niveles 1-2; escritorio sin cambios.
- Limpieza de asignaciones por fotograma en updateScene (Sets reutilizados, bucles for-in en vez de Object.keys, DOM cacheado, filtrado de semaforos en sitio): menos presion sobre el recolector de basura en el movil. Sin cambios en reglas, trafico, velocidades ni aspecto del juego.
- El juego corre en la pantalla (navegador), no en el servidor: `public/game-engine.js` tiene la simulacion a 60 Hz y `screen.js` la ejecuta directamente. El telefono se conecta a la pantalla con WebRTC (canal de datos, mismo Wi-Fi, ~10-20 ms); el servidor solo sirve archivos y hace de senalizacion (oferta/respuesta/ICE por Socket.IO).
- Si el canal directo falla o no se abre en 8 s, el juego sigue por el servidor como antes (plan B automatico, sin que el usuario haga nada). El teclado de la pantalla siempre responde al instante; el giroscopio/tilt con calibracion sigue igual. El carro NO vuelve solo al centro al soltar (asi lo pidio Walter).
- WebRTC necesita contexto seguro: funciona en Render (HTTPS) y en localhost. En una IP local http://192.168.x.x puede bloquearse y el juego cae al plan B automaticamente.
- Para probar en local: `PORT=3102 FORCE_HTTP=1 node app/index.js`, abre http://localhost:3102/screen.html y escanea el QR con el telefono (misma red) o abre http://localhost:3102/phone.html?room=XXXXXX en otra pestana.

## Probar en tu PC
```
npm install
npm start
```
Abre http://localhost:3000/screen.html (PORT se puede cambiar con la variable PORT).
