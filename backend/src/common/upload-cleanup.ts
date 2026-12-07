import { existsSync, unlinkSync } from 'node:fs';
import { resolve, sep } from 'node:path';

/**
 * Elimina únicamente archivos almacenados dentro de la carpeta uploads del
 * proyecto. Nunca sigue rutas proporcionadas por el cliente: recibe rutas
 * recuperadas desde la base de datos y aun así comprueba el directorio raíz.
 */
export function eliminarArchivosSubidos(rutas: string[]): void {
  const raizUploads = resolve(process.cwd(), 'uploads');
  const prefijoSeguro = `${raizUploads}${sep}`;

  for (const ruta of rutas) {
    if (!ruta) continue;

    const rutaAbsoluta = resolve(ruta);
    if (!rutaAbsoluta.startsWith(prefijoSeguro)) continue;

    try {
      if (existsSync(rutaAbsoluta)) unlinkSync(rutaAbsoluta);
    } catch (error) {
      // La eliminación de registros ya quedó confirmada en BD. Un fallo al
      // borrar el archivo físico no debe convertir la operación en un falso
      // error ni exponer rutas al cliente; se deja trazabilidad en el servidor.
      console.warn('[Wydovibe] No se pudo limpiar un archivo subido:', error);
    }
  }
}
