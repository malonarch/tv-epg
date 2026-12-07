# EPG automático (GitHub Actions)

Esta carpeta es un repositorio mínimo: **solo la grilla de programación**.
No contiene claves ni canales, así que puede ser público sin problema.

GitHub ejecuta `build_epg.js` cada 6 horas, regenera `epg.json` y lo guarda.
El reproductor lo descarga desde `raw.githubusercontent.com` (tiene CORS abierto).

**Fuentes:**

1. **open-epg.com** (principal): Argentina, Uruguay, Paraguay, México, España,
   Chile, Perú y Corea del Sur. Se descargan solo esos archivos.
2. **EPGShare01** (noticias, FAST y respaldos): US2 (BBC, CNN, CNN
   Internacional, Fox News, Estrella TV, TyC Sports Int., BEIN Ñ Sport), JM1
   (Flow Sports), PLEX1 (Telemundo Noticias, CanelaTV Novelas & Dramas,
   RCN MÁS) y ES1 (Distrito TV). Se descarga únicamente el archivo necesario y,
   si falla, esos canales se buscan en open-epg o quedan sin guía; el resto no
   se ve afectado.

---

## 1. Crear el repositorio

1. Entrá a https://github.com/new
2. Nombre: `tv-epg`
3. Visibilidad: **Public** (obligatorio: las URLs de repos privados no se pueden leer desde la web)
4. **No** marques "Add a README file"
5. Create repository

## 2. Subir los archivos

En la página del repo recién creado:

1. **Add file → Upload files**
2. Arrastrá `build_epg.js` y `epg.json`
3. Commit changes

Después, para el workflow:

1. **Add file → Create new file**
2. En el nombre escribí exactamente: `.github/workflows/epg.yml`
3. Pegá el contenido de `.github/workflows/epg.yml` de esta carpeta
4. Commit changes

## 3. Activarlo

1. Pestaña **Actions**
2. Si aparece un botón "I understand my workflows, go ahead and enable them", tocarlo
3. Entrá a **Actualizar EPG → Run workflow → Run workflow**
4. En ~1 minuto tiene que aparecer en verde y el `epg.json` del repo se actualiza

## 4. Conectar el reproductor

La URL de la grilla es:

```
https://raw.githubusercontent.com/malonarch/tv-epg/main/epg.json
```

Ya está puesta en `index ori.html`, en la constante `EPG_JSON_URL`.
Si algún día cambiás de usuario o de repo, actualizá esa línea y volvé a subir el HTML.

---

## Agregar o quitar canales

El bot lee la lista desde el paste publicado en cada ejecución
(`https://pastebin.com/raw/cgeQU586`). No hace falta tocar este repositorio.

- **Quitar un canal**: no hay nada que hacer. En la próxima pasada (máx. 6 h)
  deja de aparecer en la grilla.
- **Agregar un canal**: se busca solo por nombre. Se ignoran mayúsculas, tildes,
  "HD/SD", espacios y signos: `ESPN 7 HD` engancha con `ESPN7.uy`. Si open-epg
  publica el canal y el nombre coincide, aparece solo. Si no coincide, queda sin
  grilla (la app funciona igual) hasta agregar una línea en `MAPA`.
- **Renombrar**: se trata como canal nuevo. Si el nombre no coincide, pierde la grilla.

En el log de Actions se ve:

```
Canales en la lista: 217 (leída)
Canales con EPG: 172 de 217
Sin grilla en la fuente: Diputados TV, Telemundo Deportes, Red Bull TV, LPF1, ...
Mapeados automáticamente: Telefe HD -> ar:Telefe.ar, ...
Desde EPGShare01: TyC Sports Int. -> us2:TyC.Sports.Internacional.USA.us2, BBC -> us2:BBC.News.(North.America).HD.us2, Telemundo Noticias -> plex1:plex.tv.Noticias.Telemundo.AHORA.plex, ...
```

Sin guía pública quedan, por ahora, los canales de eventos/FAST y algunos
regionales: *LPF1–9*, *Red Bull TV*, *Telemundo Deportes*, *CanelaTV* (las
otras tres señales), *Rakuten TV*, *MiamiTV*, *Televisa*, *Unife*, *CM
Musical*, *Energy TV Music*, *Azteca Internacional*, *RT en Español*, *GEN TV*,
*NPY* y otros. La app funciona igual sin ellos.

Los IDs de EPGShare01 se verificaron con `epg_ripper_ALL_SOURCES1.txt`. No se
mapearon `Unifé.TV.pt`, `CMTV.HD.pt`, `Energy.es` ni `Televisa.(XERV).mx`
porque son canales distintos (portugués/España y la estación local de
Guadalajara), aunque el nombre se parezca. `TyC.Sports.International(TYCS).co`
existe pero no trae programas; por eso TyC usa la señal de US2.

Si el paste no se puede leer desde GitHub, el log dice `(respaldo: MAPA)` y
genera la grilla solo para los canales conocidos.

---

## Notas

- Los horarios del cron (`20 */6 * * *`) son UTC y GitHub puede demorar unos minutos.
- Si la descarga de open-epg falla, el script **no** sobrescribe `epg.json`:
  se conserva la última grilla buena y el workflow queda en rojo (solo avisa).
- Si falla solo EPGShare01, el script sigue y guarda la grilla de open-epg; los
  canales de respaldo quedan sin guía en esa pasada.
- GitHub desactiva los workflows programados tras 60 días **sin actividad**.
  Como el bot hace commit cada 6 horas, no debería pasar; si pasa, se reactiva
  con un clic en Actions.
- Para forzar una actualización en cualquier momento: Actions → Run workflow.
