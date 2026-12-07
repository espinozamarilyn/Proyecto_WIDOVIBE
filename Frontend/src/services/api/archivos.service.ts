import { apiService } from "./api.service";

export interface ArchivoAdjunto {
  id: string;
  mensajeId: string;
  nombreOriginal: string;
  tipoMime: string;
  tamanoBytes: string;
  estadoValidacion: "pendiente" | "aprobado" | "rechazado";
  creadoEn: string | null;
}

class ArchivosService {
  async subir(mensajeId: string, archivo: File): Promise<ArchivoAdjunto> {
    const datos = new FormData();
    datos.append("archivo", archivo);
    return apiService.request<ArchivoAdjunto>(
      `/archivos/mensaje/${encodeURIComponent(mensajeId)}`,
      { method: "POST", body: datos },
    );
  }

  listar(mensajeId: string): Promise<ArchivoAdjunto[]> {
    return apiService.get<ArchivoAdjunto[]>(
      `/archivos/mensaje/${encodeURIComponent(mensajeId)}`,
    );
  }

  obtenerContenido(archivoId: string): Promise<Blob> {
    return apiService.descargarBlob(`/archivos/${encodeURIComponent(archivoId)}/descargar`);
  }

  async descargar(archivo: ArchivoAdjunto): Promise<void> {
    const blob = await apiService.descargarBlob(
      `/archivos/${encodeURIComponent(archivo.id)}/descargar`,
    );
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = archivo.nombreOriginal;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export const archivosService = new ArchivosService();
