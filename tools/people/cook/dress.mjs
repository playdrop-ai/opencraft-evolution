/**
 * What a body has been through, painted by its place in space so that no seam shows: `c` colour, `cut` 0 where cloth is gone,
 * `r` roughness, `n` bumps; `p` in metres with the feet at 0 and the arms stretched out, `kind`: 0 skin, 1 upper cloth, 2 trousers, 3 leather,
 * 4 eyes, 5 mouth.
 */
export const DRESS = {
  none: `void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {}`,
  worn: `void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {
    // Dust of the road on boots and hems.
    float dust = smoothstep(0.42, 0.0, p.y) * smoothstep(0.35, 0.7, fbm(p * 14.0));
    if (kind == 2 || kind == 3) { c = mix(c, vec3(0.19, 0.145, 0.10), dust * 0.55); r = mix(r, 0.95, dust); }
  }`,
  /** Someone who has lain in wet woods for a season: skin gone the green grey of lichen, veins, dry moss on it, and what is left of a shirt and trousers. No blood and no wound: the game is for everyone. */
  rot: `void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {
    float grey = dot(c, vec3(0.2126, 0.7152, 0.0722)), blotch = fbm(p * 7.0 + 3.0), fine = fbm(p * 42.0), arm = abs(p.x);
    float vein = pow(1.0 - abs(fbm(p * vec3(19.0, 11.0, 19.0) + 11.0) * 2.0 - 1.0), 14.0);
    if (kind == 0) {
      vec3 pale = mix(vec3(0.42, 0.50, 0.33), vec3(0.285, 0.355, 0.24), blotch), livid = vec3(0.15, 0.19, 0.12);
      float set = smoothstep(0.5, 0.72, fbm(p * 5.0 + 20.0));
      vec3 dead = mix(pale, livid, set * 0.8) * clamp(0.25 + 1.6 * grey, 0.2, 0.95) * (0.62 + 0.6 * fine);
      dead = mix(dead, vec3(0.07, 0.095, 0.062), vein * 0.5);
      // Around the eyes and mouth, at finger tips and on the feet the skin has turned dark first.
      float face = smoothstep(0.075, 0.02, length((p - vec3(sign(p.x) * 0.034, 1.62, 0.11)) * vec3(1.0, 1.1, 0.7)));
      float ends = smoothstep(0.70, 0.86, arm) + smoothstep(0.16, 0.02, p.y);
      dead *= mix(1.0, 0.34, clamp(max(face, ends * 0.7), 0.0, 1.0));
      // Moss grows on it in dry crumbs.
      float moss = smoothstep(0.60, 0.70, fbm(p * 9.0 + 41.0) + 0.10 * (fbm(p * 90.0) - 0.5));
      c = mix(dead, mix(vec3(0.045, 0.062, 0.022), vec3(0.095, 0.125, 0.045), fbm(p * 90.0)), moss * 0.85); r = mix(mix(0.62, 0.8, fine), 0.95, moss);
      n += (vec2(fbm(p * 95.0), fbm(p * 95.0 + 9.0)) - 0.5) * (0.5 + 0.7 * moss);
      float mud = smoothstep(0.5, 0.75, fbm(p * 12.0 + 60.0)) * 0.55; c = mix(c, vec3(0.06, 0.045, 0.03), mud);
    } else if (kind == 1 || kind == 2) {
      // Cloth: soaked, sun-bleached, torn from the hems upward.
      float big = fbm(p * 6.0 + 9.0), hem = kind == 1 ? max(smoothstep(0.46, 0.66, arm), smoothstep(1.13, 0.97, p.y)) : smoothstep(0.52, 0.12, p.y) * 1.15 - smoothstep(0.45, 0.62, p.y) * 0.5, thread = noise(p * vec3(240.0, 30.0, 240.0));
      float tear = big + 0.12 * fbm(p * vec3(40.0, 9.0, 40.0)) + 0.36 * hem + 0.03 * thread; cut = tear > 0.78 ? 0.0 : 1.0;
      float edge = smoothstep(0.68, 0.78, tear); c = mix(c, vec3(grey), 0.35) * vec3(0.98, 0.93, 0.82);
      float dirt = smoothstep(0.3, 0.75, fbm(p * 11.0 + 30.0)); c *= mix(0.95, 0.30, dirt); c *= mix(1.0, 0.45, edge);
      // Where water ran down it the cloth has gone green.
      float green = smoothstep(0.52, 0.66, fbm(vec3(p.x * 9.0, p.y * 2.6, p.z * 9.0) + 70.0)) * (kind == 1 ? smoothstep(0.95, 1.38, p.y) : 0.35); c = mix(c, vec3(0.062, 0.072, 0.034), green * 0.6);
      r = 0.9;
    } else if (kind == 4) { c = mix(vec3(0.50, 0.49, 0.40), c, 0.16); r = 0.22; }
    else if (kind == 5) { c = mix(c, vec3(0.16, 0.10, 0.045), 0.6) * 0.7; r = 0.45; }
    else { c = mix(c, vec3(0.055, 0.045, 0.035), 0.6); r = 0.92; }
  }`,
  /** The same for the toon look: few flat tones with clean edges. Holes in the cloth are painted, because there is no body under it. */
  rot4: `float spot(vec3 p, vec3 at, vec3 size) { vec3 q = (p - at) / size; q *= 1.0 + 0.55 * (fbm(p * 26.0) - 0.5); return length(q); }
  void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {
    float a = fbm(p * 5.0 + 3.0), g = dot(c, vec3(0.2126, 0.7152, 0.0722)); vec3 skin = vec3(0.255, 0.325, 0.18), livid = vec3(0.165, 0.215, 0.135), moss = vec3(0.095, 0.15, 0.05), rot = vec3(0.028, 0.038, 0.024);
    // Eyes: a pale ring that glows out of the dark.
    if (kind == 4) { c = c.r + c.g + c.b > 1.35 ? vec3(0.055, 0.03, 0.025) : g > 0.05 ? vec3(0.95, 0.72, 0.16) : vec3(0.015, 0.008, 0.006); return; }
    bool bare = kind == 0 || (kind == 2 && (abs(p.x) > 0.385 || (p.y > 0.17 && p.y < 0.545)));
    if (bare) {
      if (g < 0.09 && kind == 0) { c *= 0.5; return; }
      if (kind == 0 && g > 0.6) { c = vec3(0.42, 0.35, 0.16); return; }
      vec3 was = c; c = mix(skin, livid, step(0.585, a));
      c = mix(c, livid * 0.8, step(length((p - vec3(sign(p.x) * 0.055, 1.612, 0.13)) * vec3(0.92, 1.1, 0.5)), 0.068)); c = mix(c, rot, step(length((p - vec3(sign(p.x) * 0.052, 1.615, 0.13)) * vec3(0.95, 1.25, 0.5)), 0.055));
      // Moss on cheek, crown, arm and shin, each with a dimmer rim. Fingers are dark at their ends.
      float w = min(min(spot(p, vec3(0.095, 1.545, 0.09), vec3(0.04, 0.045, 0.09)), spot(p, vec3(-0.07, 1.83, 0.02), vec3(0.075, 0.05, 0.08))), min(spot(p, vec3(-0.47, 1.33, 0.0), vec3(0.055, 0.09, 0.09)), spot(p, vec3(0.1, 0.36, 0.06), vec3(0.06, 0.06, 0.09))));
      c = mix(c, livid * 0.86, step(w, 1.2)); c = mix(c, moss, step(w, 0.92));
      c = mix(c, livid * 0.55, step(0.80, abs(p.x) + 0.05 * a));
    } else {
      c = mix(c, vec3(g) * vec3(1.05, 0.95, 0.75), 0.45); c *= mix(1.0, 0.62, step(0.565, fbm(p * 5.5 + 60.0)));
      if (kind == 1 || kind == 2) {
        // A patch sewn on the chest, a rent at the side, one at the back, one knee through.
        vec2 sewn = abs((p.xy - vec2(0.055, 1.27)) / vec2(0.052, 0.06)); float patchEdge = max(sewn.x, sewn.y); if (kind == 1 && p.z > 0.0 && patchEdge < 1.0) c = patchEdge > 0.78 && fract((p.x + p.y) * 34.0) > 0.5 ? vec3(0.07, 0.05, 0.035) : vec3(0.20, 0.135, 0.09);
        float w = min(spot(p, vec3(-0.115, 1.14, 0.13), vec3(0.07, 0.085, 0.09)), min(spot(p, vec3(0.11, 0.62, 0.09), vec3(0.07, 0.08, 0.12)), spot(p, vec3(0.06, 1.2, -0.13), vec3(0.08, 0.10, 0.08))));
        c = mix(c, rot, step(w, 1.12)); c = mix(c, mix(skin, livid, step(0.5, a)) * 0.8, step(w, 0.95));
        float hem = kind == 1 ? 0.0 : smoothstep(0.62, 0.50, p.y); c = mix(c, rot, step(0.74, hem * 0.35 + fbm(vec3(p.x * 40.0, p.y * 4.0, p.z * 40.0))));
      }
    }
  }`,
  /** Old bone: pits and hair cracks in the relief, earth in the hollows, and black where the eyes were. */
  bones: `float grain(vec3 p) { return 0.55 * noise(p * 190.0) + 0.3 * noise(p * 420.0) + 1.3 * smoothstep(0.60, 0.75, fbm(p * 60.0)) + 0.9 * smoothstep(0.03, 0.0, abs(fbm(p * vec3(26.0, 9.0, 26.0) + 5.0) - 0.5)); }
  void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {
    float a = fbm(p * 9.0 + 2.0), b = fbm(p * 34.0 + 11.0), g = grain(p); vec3 bone = mix(vec3(0.47, 0.385, 0.255), vec3(0.62, 0.555, 0.42), smoothstep(0.35, 0.62, a));
    if (kind == 5) { c = mix(vec3(0.56, 0.47, 0.30), vec3(0.30, 0.19, 0.09), smoothstep(0.35, 0.75, b)); r = 0.38; return; }
    c = bone * mix(1.0, 0.62, smoothstep(0.44, 0.66, b)); c = mix(c, vec3(0.15, 0.098, 0.052), 0.72 * smoothstep(0.50, 0.68, fbm(p * 15.0 + 31.0)));                 // stains of earth
    c *= 1.0 - 0.45 * smoothstep(0.5, 1.6, g); c = mix(c, vec3(0.085, 0.092, 0.04), 0.5 * smoothstep(0.6, 0.72, fbm(p * 12.0 + 77.0)) * smoothstep(-0.2, 0.6, look.y));       // moss on what looks up
    float eyes = length((p - vec3(sign(p.x) * 0.030, 1.617, 0.048)) * vec3(1.0, 1.05, 0.62)); c = mix(c, vec3(0.012, 0.009, 0.007), smoothstep(0.024, 0.017, eyes));
    c = mix(c, vec3(0.02, 0.014, 0.01), smoothstep(0.018, 0.010, length((p - vec3(0.0, 1.588, 0.066)) * vec3(1.4, 0.8, 0.8))));
    r = mix(0.62, 0.92, smoothstep(0.4, 0.7, b)); vec3 u = dFdx(p), v = dFdy(p); n += clamp(-vec2(dFdx(g) / max(length(u), 1e-6), dFdy(g) / max(length(v), 1e-6)) * 0.0011, -0.7, 0.7);
  }`,
  /** Drawn bone: two tones with a clean edge, a few cracks, and black sockets. */
  bones4: `void dress(inout vec3 c, inout float cut, inout float r, inout vec2 n, vec3 p, vec3 look, int kind) {
    float a = fbm(p * 7.0 + 2.0); if (kind == 5) { c = vec3(0.80, 0.70, 0.48); r = 0.8; return; }
    c = mix(vec3(0.66, 0.58, 0.40), vec3(0.76, 0.69, 0.52), step(0.47, a)); c = mix(c, vec3(0.40, 0.31, 0.18), step(0.585, fbm(p * 13.0 + 31.0)));
    c = mix(c, vec3(0.17, 0.11, 0.06), step(abs(fbm(p * vec3(11.0, 5.0, 11.0) + 5.0) - 0.5), 0.0045));
    vec3 q = vec3(p.x, p.y, p.z); float eyes = length((q - vec3(sign(p.x) * 0.0425, 1.616, 0.07)) * vec3(1.0, 1.05, 0.5)); c = mix(c, vec3(0.03, 0.018, 0.02), step(eyes, 0.0305)); c = mix(c, vec3(0.04, 0.022, 0.02), step(length((q - vec3(0.0, 1.578, 0.095)) * vec3(1.3, 0.75, 0.7)), 0.0165));
    r = 0.9;
  }`,
};
