import { Component, type ReactNode } from 'react';
import { clearOperation } from '../save';

/** Ошибка вместо пустого экрана: видно, что случилось, и есть как выбраться. */
export class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="opcrash" role="alert">
        <h1>Игра остановилась</h1>
        <p>Перезагрузите страницу: операция сохранена. Если не поможет, начните заново.</p>
        <code>{error.message}</code>
        <button className="btn btn--primary" onClick={() => location.reload()}>
          Перезагрузить
        </button>
        <button
          className="btn"
          onClick={() => {
            clearOperation();
            location.reload();
          }}
        >
          Стереть сохранение и начать заново
        </button>
      </main>
    );
  }
}
