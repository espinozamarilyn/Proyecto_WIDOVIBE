export interface EntradaQuechua {
  quechua: string;
  espanol: string;
  categoria: string;
  nota?: string;
  estado?: string;
  fuente?: string;
  autoTraducir?: boolean;
}

export declare const DICCIONARIO_QUECHUA: EntradaQuechua[];
export declare function resolverTraduccionLocalQuechua(texto: string): string | null;
export declare function buscarEntradasQuechua(consulta: string): EntradaQuechua[];
