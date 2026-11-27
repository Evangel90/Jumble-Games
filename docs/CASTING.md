# Jumble Games: the cast

The cast is eight fictional contestants, one per seat. They were **designed and built by script** with MakeHuman (the MPFB2 add-on for Blender), using only MakeHuman's CC0 system assets. No AI generation was used, nobody is modelled on a real person, and no attribution is required.

- **Source of truth:** `assets-src/characters/cast.json`
- **Build script:** `tools/characters/build.py`
- **Output:** `app/public/characters/<id>.glb`

| Seat | Colour | Glyph | Contestant | Build |
|---|---|---|---|---|
| 1 | Sky `#4FC8FF` | ◆ | **Dami**, 28 | Nigerian man, athletic, short dark hair |
| 2 | Amber `#FFB020` | ▲ | **Rosa**, 35 | Latina woman, dark ponytail |
| 3 | Lime `#8EE04A` | ● | **Kenji**, 22 | Japanese man, slim, black side-swept hair |
| 4 | Teal `#1FD1C1` | ■ | **Aisha**, 25 | Somali woman, tall, long dark hair |
| 5 | Azure `#3D8BFF` | ✚ | **Bjorn**, 45 | Scandinavian man, heavyset, shaved head |
| 6 | Violet `#9A6BFF` | ★ | **Priya**, 32 | South Asian woman, dark braid |
| 7 | Magenta `#F255C8` | ⬢ | **Marcus**, 55 | African-American man, stocky, short grey hair |
| 8 | Ivory `#E9E4D8` | ⬟ | **Lena**, 22 | Eastern European woman, petite, platinum bob |

## Uniform

- **Top:** a fitted top in the seat colour. Long sleeves for the men's cut, short sleeves for the women's.
- **Bottoms:** charcoal trousers.
- **Shoes:** white sneakers.
- No numbers, no logos, no tracksuits, no masks.

The garments come from MakeHuman's casual suits. The build re-materials them: the top becomes a flat seat colour (which removes MakeHuman's logo) and the trousers become charcoal. Each keeps its original normal map, so the folds stay.

The glowing LED seat badge (glyph, or ciphertext while moves are encrypted) is attached in code to the `mixamorigSpine2` bone.

## What each GLB contains

- MakeHuman's **Mixamo-compatible 52-bone skeleton** (`mixamorig*` bone names), so Mixamo animation clips play directly.
- Body, eyes, eyebrows, eyelashes, teeth, hair, top/trousers and shoes. About 33–40k triangles per contestant; WebP textures at 1024 px.
- Material fixes made in the build:
  - skin, clothes and teeth are opaque;
  - hair, brows, lashes, eyes (cornea) and shoes (socks) use alpha-clip;
  - sock tops are trimmed so they don't poke through trouser hems.

## Rebuilding

One-time setup:
1. Install Blender 5.x: `brew install --cask blender`.
2. Install the MPFB extension: `blender -b --online-mode -c extension install -e mpfb`.
3. Download the MakeHuman CC0 system assets into `assets-src/vendor/mh_system/`. See `makehuman_system_assets_cc0.zip` at static.makehumancommunity.org.
4. Symlink each asset folder (clothes, eyebrows, eyelashes, eyes, hair, proxymeshes, skins, teeth, tongue) into `~/Library/Application Support/Blender/5.x/extensions/.user/blender_org/mpfb/data/`.
5. Download MakeHuman's `faceunits01` pack (ARKit face units, CC0, by Mika Suominen) from static.makehumancommunity.org into `assets-src/vendor/faceunits01/`, and symlink its `targets` folder into the same `mpfb/data/` folder as `targets`.

The build adds 31 face shape keys (blinks, brows, smile, frown, jaw, lips) carried onto the brows, lashes and hair, two eye bones for gaze, a once-subdivided top with the body's own weights at the neckline, and then compresses each GLB with meshopt (`npx @gltf-transform/cli`), about 1 MB per contestant.

Then run:

```
tools/characters/build.sh            # all eight
tools/characters/build.sh dami lena  # just some
```

To preview, run `npm run dev` in `app/`, then open `/?view=cast`. It shows animation buttons and a side-by-side with the Mixamo comparison character (`mixamo_ch06`); add `&ids=dami,rosa,...` to choose who appears. Add `&ids=dami&z=0.8&y=1.75&ty=1.7` for a face close-up.

## Still to do

- [x] Facial expression morph targets from MakeHuman's ARKit face units, with brows, lashes and hair following. `app/src/scene/characters/life.ts` drives blinks, gaze, expressions and talking.
- [x] Mixamo animation clips: nine are in `assets-src/animations/`, converted to `app/public/animations/*.glb` by `tools/characters/convert_fbx.py`. `app/src/scene/characters/retarget.ts` retargets them at load time onto any Mixamo-named skeleton, which covers both MakeHuman's A-pose rig and Mixamo characters.
- [ ] LED seat badge and glyph on the chest.
- [x] Mesh compression (meshopt): the cast is about 8.7 MB (textures were already WebP).
