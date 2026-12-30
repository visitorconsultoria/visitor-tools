export type ApiFaturamento = { iniciar(ouvinte: unknown): void; encerrar(): void; doc(caminho: string): unknown }
export declare function criarApiFaturamento(opcoes: {
  apiUrl: (caminho: string) => string
  cabecalhos: () => Record<string, string>
  intervalo?: number
}): ApiFaturamento
