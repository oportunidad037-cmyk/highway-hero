# Highway Hero – Guía para publicar en Render

## Estructura del repositorio
```
highway-hero/
├─ app/index.js        (servidor v2.0)
├─ public/
│   ├─ screen.html     <-- TU screen.html (no incluido aquí, copia el tuyo)
│   ├─ screen.js       (v3.11)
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

## Probar en tu PC
```
npm install
npm start
```
Abre http://localhost:3000/screen.html (PORT se puede cambiar con la variable PORT).
