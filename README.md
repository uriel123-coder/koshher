# Koshher

Buscador de productos kosher enfocado en **México**, con apoyo de agencias de Norteamérica. Incluye **Escanear Empaque** (foto + OCR y código de barras) como ayuda rápida.

## Qué hace

Escribes un producto o marca (o escaneas el empaque) y la app consulta en vivo:

- KMD México
- One Kosher
- Ka Kosher (Kehilá)
- **MK Monterrey** (Monterrey Kosher, México — [koshermonterrey.com](https://www.koshermonterrey.com/))
- Is It Kosher (agregador)
- OU Kosher
- OK Kosher
- MK Canadá (Montreal / mk.ca) — fuente secundaria, no confundir con MK Monterrey

Si no hay coincidencias, lo dice claro. **No inventa certificaciones.**

### Escanear Empaque

1. En la home: **Escanear Empaque** (cámara + OCR con Tesseract.js), **Código de barras**, o **Subir foto**.
2. Resultado en 3 estados: parece kosher (sello/listas), no se detectó sello, o no kosher/dudoso solo con evidencia explícita.
3. **Investigar a fondo** llena el buscador con marca/producto o el código leído.

El escaneo es ayuda rápida: confirma el sello real y la lista oficial. No es psak rabínico.

## Cómo correrlo en local

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

```bash
npm run build && npm start
```

Deploy opcional: cualquier host de Next.js (p. ej. Vercel) con `npm run build`.

## API

```
GET /api/search?q=sabritas
```

También acepta códigos de barras numéricos si aparecen en las fuentes consultadas.

## Aviso legal / kashrut

Las listas cambian. Koshher **no emite psak rabínico**: es un buscador de listas públicas. Siempre confirma el sello en el empaque y, si hace falta, con la agencia.
