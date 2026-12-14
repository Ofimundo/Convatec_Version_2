import fs from 'fs';
import path from 'path';
import os from 'os';

export interface SystemPaths {
  rutaPendientes: string;
  rutaProcesados: string;
  rutaSubirComidor: string;
  rutaDocumentosComidor: string;
}

const CONFIG_FILE = path.join(process.cwd(), 'config_rutas.json');
const PROPS_FILE = path.join(process.cwd(), 'Comidor', 'Processwatchandrun', 'application.properties');

function isDirWritable(dirPath: string): boolean {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function getHomeDir(): string {
  return process.env.USERPROFILE || process.env.HOME || os.homedir();
}

export function expandEnvVars(str: string): string {
  if (!str) return '';
  const homeDir = getHomeDir();
  let expanded = str.replace(/%([^%]+)%/g, (match, name) => {
    const upper = name.toUpperCase();
    if (upper === 'USERPROFILE' || upper === 'HOME') {
      return homeDir;
    }
    return process.env[name] ?? match;
  });

  if (expanded.startsWith('~')) {
    expanded = path.join(homeDir, expanded.slice(1));
  }

  if (process.platform !== 'win32') {
    expanded = expanded.replace(/\\/g, '/');
  }

  return path.normalize(expanded);
}

export function isInvalidForCurrentOS(dirPath: string): boolean {
  if (!dirPath) return true;
  if (process.platform !== 'win32' && /^[a-zA-Z]:[\\/]/.test(dirPath)) {
    return true;
  }
  return false;
}

/**
 * Resuelve automáticamente la carpeta base de Convatec según el entorno:
 * 1. Variable CONVATEC_BASE_DIR si está definida.
 * 2. Desktop del usuario (o OneDrive\Desktop en Windows si aplica).
 * 3. ~/Convatec en servidores/VMs Linux sin carpeta Desktop.
 * 4. <proyecto>/Convatec si el home del usuario no tiene permisos de escritura (p.ej. servicios/Docker).
 */
export function resolveBaseConvatecDir(): string {
  if (process.env.CONVATEC_BASE_DIR) {
    return expandEnvVars(process.env.CONVATEC_BASE_DIR);
  }

  const homeDir = getHomeDir();
  const candidates = [path.join(homeDir, 'Desktop')];

  if (process.platform === 'win32') {
    candidates.push(path.join(homeDir, 'OneDrive', 'Desktop'));
  }

  for (const desktopDir of candidates) {
    if (fs.existsSync(desktopDir) && isDirWritable(desktopDir)) {
      return path.join(desktopDir, 'Convatec');
    }
  }

  if (fs.existsSync(homeDir) && isDirWritable(homeDir)) {
    return path.join(homeDir, 'Convatec');
  }

  return path.join(process.cwd(), 'Convatec');
}

export function getDefaultPaths(): SystemPaths {
  const convatecDir = resolveBaseConvatecDir();
  return {
    rutaPendientes: path.join(convatecDir, 'Pendientes'),
    rutaProcesados: path.join(convatecDir, 'Procesados'),
    rutaSubirComidor: path.join(convatecDir, 'SubirComidor'),
    rutaDocumentosComidor: path.join(convatecDir, 'DocumentosComidor'),
  };
}

export function ensureDirectoriesExist(paths: SystemPaths): string[] {
  const errors: string[] = [];
  Object.values(paths).forEach((dirPath) => {
    try {
      const expanded = expandEnvVars(dirPath);
      if (expanded && !fs.existsSync(expanded)) {
        fs.mkdirSync(expanded, { recursive: true });
      }
    } catch (e: any) {
      const msg = `${dirPath}: ${e?.message || e}`;
      console.warn(`No se pudo crear carpeta ${msg}`);
      errors.push(msg);
    }
  });
  return errors;
}

export function syncApplicationProperties(paths: SystemPaths): void {
  if (!fs.existsSync(PROPS_FILE)) return;
  try {
    let propsContent = fs.readFileSync(PROPS_FILE, 'utf-8');
    const formatForProps = (p: string) =>
      process.platform === 'win32' ? p.replace(/\//g, '\\') : p.replace(/\\/g, '/');

    propsContent = propsContent.replace(/^sourceDir\s*=\s*.*/m, `sourceDir = ${formatForProps(paths.rutaSubirComidor)}`);
    propsContent = propsContent.replace(/^targetDir\s*=\s*.*/m, `targetDir = ${formatForProps(paths.rutaDocumentosComidor)}`);
    fs.writeFileSync(PROPS_FILE, propsContent, 'utf-8');
  } catch (e) {
    console.error('Error updating application.properties:', e);
  }
}

export function savePathsConfig(paths: SystemPaths): void {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(paths, null, 2), 'utf-8');
  syncApplicationProperties(paths);
}

/**
 * Inicializa y garantiza que las rutas existan en disco para cualquier entorno,
 * migrando automáticamente si config_rutas.json no existe o pertenece a otra máquina/SO.
 */
export function initializeSystemPaths(): { paths: SystemPaths; errors: string[] } {
  const defaults = getDefaultPaths();
  let finalPaths = defaults;
  let shouldPersist = !fs.existsSync(CONFIG_FILE);

  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
      const data = JSON.parse(content);

      const loaded: SystemPaths = {
        rutaPendientes: expandEnvVars(data.rutaPendientes) || defaults.rutaPendientes,
        rutaProcesados: expandEnvVars(data.rutaProcesados) || defaults.rutaProcesados,
        rutaSubirComidor: expandEnvVars(data.rutaSubirComidor) || defaults.rutaSubirComidor,
        rutaDocumentosComidor: expandEnvVars(data.rutaDocumentosComidor) || defaults.rutaDocumentosComidor,
      };

      const currentHome = getHomeDir();
      const needsMigration = Object.values(loaded).some((p) => {
        if (isInvalidForCurrentOS(p)) return true;
        const lower = p.toLowerCase();
        return lower.includes('c:\\users\\') && !lower.startsWith(currentHome.toLowerCase()) && !fs.existsSync(p);
      });

      if (needsMigration) {
        finalPaths = defaults;
        shouldPersist = true;
      } else {
        finalPaths = loaded;
      }
    } catch (e) {
      console.error('Error reading config_rutas.json:', e);
      finalPaths = defaults;
      shouldPersist = true;
    }
  }

  let errors = ensureDirectoriesExist(finalPaths);

  // Si falló la creación en las rutas configuradas (p.ej. permisos), intentar respaldo local en el proyecto
  if (errors.length > 0) {
    const fallbackDir = path.join(process.cwd(), 'Convatec');
    const fallbackPaths: SystemPaths = {
      rutaPendientes: path.join(fallbackDir, 'Pendientes'),
      rutaProcesados: path.join(fallbackDir, 'Procesados'),
      rutaSubirComidor: path.join(fallbackDir, 'SubirComidor'),
      rutaDocumentosComidor: path.join(fallbackDir, 'DocumentosComidor'),
    };
    const fallbackErrors = ensureDirectoriesExist(fallbackPaths);
    if (fallbackErrors.length === 0) {
      finalPaths = fallbackPaths;
      errors = [];
      shouldPersist = true;
    }
  }

  if (shouldPersist && errors.length === 0) {
    try {
      savePathsConfig(finalPaths);
    } catch (e) {
      console.warn('No se pudo guardar config_rutas.json automáticamente:', e);
    }
  }

  return { paths: finalPaths, errors };
}
