declare namespace Express {
  namespace Multer {
    interface File {
      fieldname: string;
      originalname: string;
      encoding: string;
      mimetype: string;
      size: number;
      destination: string;
      filename: string;
      path: string;
      buffer: Buffer;
    }
  }
}

declare module 'multer' {
  type ArchivoSubido = Express.Multer.File;
  type CallbackDestino = (error: Error | null, destino: string) => void;
  interface OpcionesAlmacenamiento {
    destination?: (req: Express.Request, file: ArchivoSubido, callback: CallbackDestino) => void;
    filename?: (req: Express.Request, file: ArchivoSubido, callback: CallbackDestino) => void;
  }
  export function diskStorage(options: OpcionesAlmacenamiento): any;
}
