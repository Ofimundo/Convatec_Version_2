import { NextResponse } from 'next/server';
import {
  SystemPaths,
  expandEnvVars,
  getDefaultPaths,
  ensureDirectoriesExist,
  initializeSystemPaths,
  savePathsConfig,
} from '@/lib/systemPaths';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const runtime = 'nodejs';

export type { SystemPaths };

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    if (searchParams.get('defaults') === 'true') {
      const defaults = getDefaultPaths();
      const errors = ensureDirectoriesExist(defaults);
      return NextResponse.json({
        success: true,
        paths: defaults,
        warnings: errors.length > 0 ? errors : undefined,
      });
    }

    const { paths, errors } = initializeSystemPaths();
    return NextResponse.json({
      success: true,
      paths,
      warnings: errors.length > 0 ? errors : undefined,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { rutaPendientes, rutaProcesados, rutaSubirComidor, rutaDocumentosComidor } = body;

    if (!rutaPendientes || !rutaProcesados || !rutaSubirComidor || !rutaDocumentosComidor) {
      return NextResponse.json({ success: false, error: 'Todas las rutas son obligatorias' }, { status: 400 });
    }

    const newPaths: SystemPaths = {
      rutaPendientes: expandEnvVars(rutaPendientes.trim()),
      rutaProcesados: expandEnvVars(rutaProcesados.trim()),
      rutaSubirComidor: expandEnvVars(rutaSubirComidor.trim()),
      rutaDocumentosComidor: expandEnvVars(rutaDocumentosComidor.trim()),
    };

    const dirErrors = ensureDirectoriesExist(newPaths);
    if (dirErrors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `No se pudieron crear algunas carpetas en disco: ${dirErrors.join('; ')}`,
          paths: newPaths,
        },
        { status: 500 }
      );
    }

    savePathsConfig(newPaths);

    return NextResponse.json({
      success: true,
      message: 'Rutas configuradas correctamente y carpetas creadas en disco',
      paths: newPaths,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
