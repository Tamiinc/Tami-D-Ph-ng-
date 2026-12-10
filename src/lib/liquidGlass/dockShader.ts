export const DOCK_VERTEX_SHADER = `
  attribute vec2 aPosition;
  void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

/**
 * Tami Chat™ Optical Liquid Glass Shader
 *
 * Authentic iOS-grade Liquid Glass optics:
 * - Subtle convex dome refraction & curved meniscus bending of the real captured backdrop.
 * - Nearly transparent hairline glass rim at rest (zero neon rainbow glow).
 * - During press-hold & horizontal drag (lensPulse -> 1.0): crystal-clear center magnification
 *   with delicate, true-to-optics RGB chromatic dispersion strictly along the thin glass edge.
 */
export const DOCK_FRAGMENT_SHADER = `
  precision mediump float;

  uniform vec3 iResolution;
  uniform float iTime;
  uniform vec4 iMouse;
  uniform sampler2D iChannel0;

  // x, y = bottom-left UV in iChannel0; z, w = UV span (width, height) in iChannel0
  uniform vec4 uTexRect;
  // x = surface mode (0.0 = dock shell, 1.0 = sliding pill), y = lensPulse (0..1), z = darkMode (0 or 1), w = velocityNorm (-1..1)
  uniform vec4 uSurfaceParams;
  // x = dockOpacity, y = dockBlurNorm, z = glassIntensity, w = lightingIntensity
  uniform vec4 uGlassControls;
  // x = dispersion, y = edgeWidthNorm, z = unused, w = unused
  uniform vec4 uPrismaticControls;

  /**
   * Soft natural spectral dispersion tint (restrained pastel optical prism, never neon).
   */
  vec3 getSubtlePrism(float t) {
    float p = fract(t) * 6.0;
    vec3 c0 = vec3(0.95, 0.42, 0.34); // Soft warm red
    vec3 c1 = vec3(0.98, 0.65, 0.30); // Warm amber
    vec3 c2 = vec3(0.96, 0.90, 0.46); // Soft gold
    vec3 c3 = vec3(0.45, 0.84, 0.68); // Seafoam mint
    vec3 c4 = vec3(0.42, 0.72, 0.96); // Optical sky blue
    vec3 c5 = vec3(0.72, 0.56, 0.94); // Soft iris violet

    if (p < 1.0) return mix(c0, c1, fract(p));
    if (p < 2.0) return mix(c1, c2, fract(p));
    if (p < 3.0) return mix(c2, c3, fract(p));
    if (p < 4.0) return mix(c3, c4, fract(p));
    if (p < 5.0) return mix(c4, c5, fract(p));
    return mix(c5, c0, fract(p));
  }

  vec3 boostSaturation(vec3 rgb, float sat) {
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(luma), rgb, sat), 0.0, 1.0);
  }

  /**
   * 16-tap Isotropic Vogel Spiral Blur Distribution.
   */
  vec4 sampleIsotropicBackdrop(vec2 centerUV, float blurRadius, vec2 resolution) {
    if (blurRadius <= 0.02) {
      return texture2D(iChannel0, clamp(centerUV, vec2(0.002), vec2(0.998)));
    }

    vec2 radiusUV = vec2(blurRadius / resolution.x, blurRadius / resolution.y) * uTexRect.zw;

    vec4 accum = vec4(0.0);
    float totalWeight = 0.0;

    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float r = sqrt((fi + 0.5) / 16.0);
      float theta = fi * 2.39996323;
      vec2 tapOffset = vec2(cos(theta), sin(theta)) * (r * radiusUV);
      vec2 tapUV = clamp(centerUV + tapOffset, vec2(0.002), vec2(0.998));

      float w = exp(-2.2 * r * r);
      accum += texture2D(iChannel0, tapUV) * w;
      totalWeight += w;
    }

    return accum / max(totalWeight, 0.0001);
  }

  void mainImage(out vec4 fragColor, in vec2 fragCoord)
  {
    vec2 res = max(iResolution.xy, vec2(1.0));
    vec2 uv = fragCoord / res;

    float aspect = res.x / res.y;
    vec2 m2 = uv - 0.5;
    vec2 p = vec2(m2.x * aspect, m2.y) * 2.0;
    float capHalf = max(aspect - 1.0, 0.0);

    vec2 pa = vec2(p.x - clamp(p.x, -capHalf, capHalf), p.y);
    float dist = length(pa);

    float px = 2.0 / res.y;
    float alphaMask = 1.0 - smoothstep(1.0 - px * 1.4, 1.0 + px * 0.4, dist);
    if (alphaMask <= 0.0001) {
      fragColor = vec4(0.0);
      return;
    }

    float isPill = uSurfaceParams.x;
    float lensPulse = clamp(uSurfaceParams.y, 0.0, 1.0);
    float isDark = uSurfaceParams.z;
    float velNorm = clamp(uSurfaceParams.w, -1.0, 1.0);
    float speed = abs(velNorm);

    float ctrlOpacity = clamp(uGlassControls.x, 0.0, 1.0);
    float ctrlBlur = clamp(uGlassControls.y, 0.0, 1.0);
    float ctrlGlass = clamp(uGlassControls.z, 0.0, 1.0);
    float ctrlLight = clamp(uGlassControls.w, 0.0, 1.0);

    float ctrlDispersion = clamp(uPrismaticControls.x, 0.0, 1.0);
    float ctrlEdgeWidth = clamp(uPrismaticControls.y, 0.05, 1.0);

    vec2 n = dist > 0.001 ? pa / dist : vec2(0.0);
    float dome = sqrt(max(0.0, 1.0 - clamp(dist * dist, 0.0, 1.0)));

    // Strong optical dome refraction inside & pronounced curved meniscus bending at the glass rim
    float magScale = (isPill > 0.5 ? (0.026 + 0.048 * lensPulse) : (0.018 + 0.028 * lensPulse)) * (0.55 + 0.70 * ctrlGlass);
    float edgeBendScale = (isPill > 0.5 ? (0.046 + 0.072 * lensPulse) : (0.040 + 0.050 * lensPulse)) * (0.55 + 0.70 * ctrlGlass);

    vec2 radialCenterDisplacement = -m2 * magScale * (0.60 + 0.40 * dome);
    float edgeCurve = pow(smoothstep(0.35, 0.99, dist), 1.85);
    vec2 edgeDisplacement = -n * (edgeCurve * edgeBendScale);

    // Fluid shear along horizontal drag velocity
    vec2 motionSkew = vec2(-velNorm * 0.018 * lensPulse * edgeCurve, 0.0);

    vec2 totalDisplacement = (radialCenterDisplacement + edgeDisplacement + motionSkew) * uTexRect.zw;
    vec2 baseTexUV = uTexRect.xy + uv * uTexRect.zw;
    vec2 refrUV = clamp(baseTexUV + totalDisplacement, vec2(0.002), vec2(0.998));

    // Crisper backdrop focus so refracted pixels remain vivid through the lens
    float shellBlur = ctrlBlur * 2.8;
    float pillBlur = ctrlBlur * mix(1.4, 0.25, lensPulse);
    float blurRadius = mix(shellBlur, pillBlur, isPill);

    vec4 bgSample = sampleIsotropicBackdrop(refrUV, blurRadius, res);

    // Richer RGB chromatic edge dispersion strictly along the curved meniscus rim
    vec3 refractedRgb = bgSample.rgb;
    float caShift = edgeCurve * (isPill > 0.5 ? (0.0028 + 0.0064 * lensPulse + 0.0045 * speed) : 0.0028) * ctrlDispersion;
    if (caShift > 0.00012) {
      vec2 caVec = n * caShift * uTexRect.zw;
      float rChan = texture2D(iChannel0, clamp(refrUV + caVec, vec2(0.002), vec2(0.998))).r;
      float bChan = texture2D(iChannel0, clamp(refrUV - caVec, vec2(0.002), vec2(0.998))).b;
      float caBlend = isPill > 0.5 ? mix(0.45, 0.85, lensPulse) : 0.42;
      refractedRgb = mix(refractedRgb, vec3(rChan, bgSample.g, bChan), caBlend);
    }
    refractedRgb = boostSaturation(refractedRgb, 1.0 + ctrlGlass * (isPill > 0.5 ? (0.28 + 0.18 * lensPulse) : 0.22));

    // Crystal-clear optical glass body tint (refracted background stays crisp & bright)
    vec3 shellTint = isDark > 0.5
      ? mix(vec3(0.88, 0.92, 0.99), vec3(0.68, 0.76, 0.89), smoothstep(-0.4, 0.4, -m2.y))
      : mix(vec3(1.0, 1.0, 1.0), vec3(0.95, 0.97, 1.0), smoothstep(-0.4, 0.4, -m2.y));

    vec3 pillTint = isDark > 0.5
      ? mix(vec3(0.97, 0.99, 1.0), vec3(0.85, 0.90, 0.98), smoothstep(-0.4, 0.4, -m2.y))
      : mix(vec3(1.0, 1.0, 1.0), vec3(0.96, 0.98, 1.0), smoothstep(-0.4, 0.4, -m2.y));

    vec3 tintColor = mix(shellTint, pillTint, isPill);

    float shellAlpha = ctrlOpacity * (isDark > 0.5 ? 0.14 : 0.34);
    float pillAlphaRest = isDark > 0.5 ? 0.18 : 0.48;
    float pillAlphaHold = mix(0.08, 0.025, dome);
    float tintAlpha = mix(shellAlpha, mix(pillAlphaRest, pillAlphaHold, lensPulse), isPill);

    vec3 baseSurface = mix(refractedRgb, tintColor, tintAlpha);

    // Bevel band & crisp outer specular rim inspired by iOS 26 Liquid Glass UI Kit
    float edgeThickness = mix(0.065, 0.145, ctrlEdgeWidth) + (isPill > 0.5 ? 0.03 * lensPulse : 0.0);
    float rimStart = 1.0 - edgeThickness;
    float prismaticRim = smoothstep(rimStart, 0.975, dist) * (1.0 - smoothstep(0.992, 1.0 + px * 0.4, dist));
    float depth = clamp(1.0 - dist, 0.0, 1.0);
    float bevelBand = smoothstep(0.02, 0.16, depth) * (1.0 - smoothstep(0.24, 0.54, depth));

    float angle = atan(n.y, n.x);
    float motionPhase = (pa.x / max(aspect, 1.0)) * 0.32 + velNorm * 0.30 + lensPulse * 0.16 + iTime * 0.08;
    float spectralPhase = fract(angle * 0.1591549 + motionPhase);
    vec3 subtlePrism = getSubtlePrism(spectralPhase);

    float dispersionIntensity = (isPill > 0.5 ? mix(0.14, 0.38 + 0.14 * speed, lensPulse) : 0.14) *
      prismaticRim * ctrlDispersion * (0.50 + 0.65 * ctrlLight);
    vec3 prismFringe = subtlePrism * dispersionIntensity;

    // Crisp specular top rim + bottom caustic + lateral glass sheen
    float lightScale = 0.62 + ctrlLight * 0.78;
    float crownHighlight = smoothstep(0.76, 0.975, dist) * smoothstep(0.12, 0.85, n.y) * (isPill > 0.5 ? (0.14 + 0.18 * lensPulse) : 0.12) * lightScale;
    float bottomRim = smoothstep(0.74, 0.975, dist) * smoothstep(-0.10, -0.82, n.y) *
      (isPill > 0.5 ? (0.08 + 0.12 * lensPulse) : 0.07) * lightScale;
    float sideSpec = smoothstep(0.80, 0.975, dist) * abs(n.x) * (isPill > 0.5 ? 0.09 * lensPulse : 0.04) * lightScale;

    float pointerGlow = 0.0;
    if (iMouse.z > 0.5) {
      vec2 mouseUV = iMouse.xy / res;
      vec2 dM = vec2((uv.x - mouseUV.x) * aspect, uv.y - mouseUV.y);
      pointerGlow = exp(-length(dM) * 4.0) * (0.07 * ctrlLight);
    }

    // Optical Fresnel glass rim reflection
    float fresnel = pow(clamp(dist, 0.0, 1.0), 3.4) * (isDark > 0.5 ? 0.24 : 0.32) * lightScale;

    vec3 finalRgb = clamp(
      baseSurface + bevelBand * (isPill > 0.5 ? 0.10 * lensPulse : 0.04) * vec3(0.95, 0.97, 1.0) + vec3(crownHighlight + bottomRim + sideSpec + pointerGlow) + fresnel * vec3(0.97, 0.99, 1.0) + prismFringe,
      0.0,
      1.0
    );

    // High center transparency so distorted/refracted background shines through
    float rimEnergy = clamp(fresnel * 1.35 + bottomRim + crownHighlight + sideSpec + dispersionIntensity * 0.85, 0.0, 0.52);
    float shellOpacity = clamp(ctrlOpacity * (isDark > 0.5 ? 0.20 : 0.28) + ctrlGlass * 0.08 + rimEnergy * 0.44, 0.14, 0.48);
    float pillRadialGlow = isPill > 0.5 ? 0.06 : 0.0;
    float pillRestOpacity = clamp(pillRadialGlow + rimEnergy * 0.38, 0.10, 0.36);
    float pillHoldOpacity = clamp(0.12 + rimEnergy * 0.46, 0.10, 0.38);
    float pillOpacity = mix(pillRestOpacity, pillHoldOpacity, lensPulse);
    float surfaceOpacity = mix(shellOpacity, pillOpacity, isPill);

    fragColor = vec4(finalRgb, alphaMask * surfaceOpacity);
  }

  void main() {
    mainImage(gl_FragColor, gl_FragCoord.xy);
  }
`;
