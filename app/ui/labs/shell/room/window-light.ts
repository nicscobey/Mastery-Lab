import * as THREE from "three";

// The light from the window (an area light) is the most work of all the
// room's lights: about a tenth of a frame. three.js works it out for every dot
// on the screen, and gets nothing for the ones that face away from the
// window, which is most of what the student sees (they face the window
// too). Here those dots are found first, and skipped.

const LAST = "#define RE_Direct_RectArea		RE_Direct_RectArea_Physical";

const SKIP = /* glsl */ `
#undef RE_Direct_RectArea
#if NUM_RECT_AREA_LIGHTS > 0
/** Some corner of the light is on the side that n faces. */
bool facesLight( const in RectAreaLight light, const in vec3 at, const in vec3 n ) {
  return dot( n, light.position - at ) + abs( dot( n, light.halfWidth ) ) + abs( dot( n, light.halfHeight ) ) > 0.0;
}
void RE_Direct_RectArea_Seen( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  bool faces = facesLight( rectAreaLight, geometryPosition, geometryNormal );
  #ifdef USE_CLEARCOAT
    faces = faces || facesLight( rectAreaLight, geometryPosition, geometryClearcoatNormal );
  #endif
  if ( faces ) RE_Direct_RectArea_Physical( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
}
#endif
#define RE_Direct_RectArea RE_Direct_RectArea_Seen`;

/** three.js's shader for its materials, with that check added. Unchanged if it isn't the one expected (a newer three.js). */
export function withSkip(chunk: string) {
  return chunk.includes(LAST) && !chunk.includes(SKIP) ? chunk.replace(LAST, () => LAST + SKIP) : chunk;
}

/** For every material made ready after this. */
export function skipUnlitByWindow() {
  THREE.ShaderChunk.lights_physical_pars_fragment = withSkip(THREE.ShaderChunk.lights_physical_pars_fragment);
}
