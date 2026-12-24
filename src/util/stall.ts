/**
 * Desiste de uma carga que parou de avançar. Conta o tempo desde o último
 * progresso, não o total: rede lenta que continua baixando não é interrompida.
 */
export function withStallTimeout<T>(start: (progress: () => void) => Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    const progress = () => {
      if (done) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        done = true;
        reject(new Error(`sem progresso por ${ms} ms`));
      }, ms);
    };
    const finish = () => {
      done = true;
      clearTimeout(timer);
    };
    progress();
    start(progress).then(
      (v) => {
        finish();
        resolve(v);
      },
      (err: unknown) => {
        finish();
        reject(err);
      },
    );
  });
}
