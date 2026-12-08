export type ShaderBurnModule = typeof import('./shaderBurn');

let cachedShaderBurnModule: ShaderBurnModule | null = null;

export function getCachedShaderBurn(): ShaderBurnModule | null {
  return cachedShaderBurnModule;
}

export function preloadShaderBurn(): void {
  if (
    cachedShaderBurnModule ||
    typeof WebGLRenderingContext === 'undefined'
  ) {
    return;
  }
  void import('./shaderBurn')
    .then((mod) => {
      cachedShaderBurnModule = mod;
    })
    .catch(() => {});
}

export async function loadShaderBurn(): Promise<ShaderBurnModule> {
  if (cachedShaderBurnModule) {
    return cachedShaderBurnModule;
  }
  const mod = await import('./shaderBurn');
  cachedShaderBurnModule = mod;
  return mod;
}
