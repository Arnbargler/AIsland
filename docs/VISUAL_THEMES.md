# Contemporary materials

AIsland now uses one warm contemporary palette. The era picker has been removed. Browsers ignore any older local theme preference. B profiles still identify the texture set as `modern` so it is easy to compare runs. The civil clock and resident history remain independent of the visual style.

## Shared materials

All eight houses share [20 exterior schemes](HOME_SHELL_FINISHES.md) and [room-specific window coverings](WINDOWS_AND_CURTAINS.md). `src/shared/visual-themes.js` maps stable finish IDs to warm wood, fabric, paint and ceramic colours, plus coordinated curtains. Recipe-specific finishes without a colour override retain their authored tint. The server only needs the registered file names for the HTTP routes.

The shared source atlases in `assets/textures/{street,buildings,homes,interiors,curtains}` supply material locations and base surfaces, including photographed wood, brick, produce and refrigerated stock. They are also inputs to the offline generators and remain necessary. The separate 1980s pack and its generation branches have been retired.

## Loading and validation

`npm run theme-textures` rebuilds the contemporary files in `assets/textures/themes/modern/`. The manifest identifies the padded cells in a 1152 × 864 sheet for full-size surfaces and normals, a 576 × 576 interior sheet, and a 512 × 512 blind and curtain atlas. The browser validates each patch against its source and destination bounds. It composes the padded replacements in CPU canvases before creating the six shared textures for streets, shops, home colour and normals, interiors and curtains. Overlay sheets need no separate GPU samplers.

The client reuses the loaded textures across resets. A pending load installs on the current views even if the world changed during the download. A failed fetch leaves fallback materials available and can retry on the next street reset. Tests in `test/visual-themes.test.js` cover regeneration, padded edges, actual composition, preservation of photographs, geometry identity, resource reuse, retry and HTTP allowlisting.
