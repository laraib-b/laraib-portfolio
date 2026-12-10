# Project structure

```
portfolio/
├── index.html                 # Main page markup
├── css/
│   └── main.css               # Site styles
├── js/
│   ├── map-config.js          # Map data: meta, links, dimensions
│   ├── map-layout-source.mjs  # Graphology + Cytoscape fCoSE layout (source)
│   ├── map-layout.bundle.js   # Browser bundle from `npm run build:map`
│   ├── map.js                 # Custom SVG sketch renderer
│   ├── scroll-reveals.js      # IntersectionObserver scroll-in animations
│   ├── lightbox.js            # Image lightbox
│   └── main.js                # Boots map, reveals, lightbox
├── assets/                    # Screenshots and doodles
├── package.json               # Map layout dependencies + build script
└── STRUCTURE.md               # This file
```

Scripts load with `defer` in order:

`map-config` → `map-layout.bundle` → `map` → `scroll-reveals` → `lightbox` → `main`.

Map positioning uses Graphology + Cytoscape fCoSE (headless). On-page drawing is custom SVG so the notebook aesthetic stays intact.
