export interface RubricRenameInput {
  rubricId: string | null;
  rubricName?: string | null;
  /** Tên đang lưu trên server, trước khi sửa trên form. */
  rubricNameBaseline?: string | null;
}

export interface RubricRename {
  id: string;
  name: string;
  from: string;
}

/**
 * Các lần đổi tên cần gọi khi lưu đề.
 * Trả về chuỗi lỗi nếu tên trống, trùng, hoặc hai rubric hoán đổi tên cho nhau.
 * Thứ tự trả về tránh đụng tên cũ của rubric khác cũng đang được đổi.
 */
export function planRubricRenames(questions: RubricRenameInput[]): RubricRename[] | string {
  const nextById = new Map<string, string>();
  const baseById = new Map<string, string>();
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q.rubricId) continue;
    const next = (q.rubricName ?? "").trim();
    if (!next) return `Câu ${i + 1}: nhập tên rubric.`;
    if (next.length > 200) return `Câu ${i + 1}: tên rubric tối đa 200 ký tự.`;
    const seen = nextById.get(q.rubricId);
    if (seen !== undefined && seen !== next) {
      return `Câu ${i + 1}: cùng một rubric không thể mang hai tên khác nhau.`;
    }
    nextById.set(q.rubricId, next);
    if (!baseById.has(q.rubricId)) {
      baseById.set(q.rubricId, (q.rubricNameBaseline ?? "").trim());
    }
  }

  const renames: RubricRename[] = [];
  const taken = new Set<string>();
  for (const [id, name] of nextById) {
    if (taken.has(name)) {
      return `Hai câu đang đặt cùng tên rubric "${name}".`;
    }
    taken.add(name);
    const from = baseById.get(id) ?? "";
    if (from !== name) renames.push({ id, name, from });
  }

  const stable = new Set(
    [...nextById.entries()]
      .filter(([id, name]) => (baseById.get(id) ?? "") === name)
      .map(([, name]) => name),
  );
  for (const item of renames) {
    if (stable.has(item.name)) {
      return `Đã có rubric tên "${item.name}" trong đề này.`;
    }
  }

  return orderRenames(renames);
}

function orderRenames(renames: RubricRename[]): RubricRename[] | string {
  const byFrom = new Map(
    renames.filter((item) => item.from).map((item) => [item.from, item]),
  );
  const waiting = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const item of renames) {
    indegree.set(item.id, 0);
    waiting.set(item.id, []);
  }
  for (const item of renames) {
    const blocker = byFrom.get(item.name);
    if (!blocker || blocker.id === item.id) continue;
    waiting.get(blocker.id)!.push(item.id);
    indegree.set(item.id, (indegree.get(item.id) ?? 0) + 1);
  }

  const queue = renames.filter((item) => indegree.get(item.id) === 0);
  const ordered: RubricRename[] = [];
  while (queue.length > 0) {
    const item = queue.shift()!;
    ordered.push(item);
    for (const nextId of waiting.get(item.id) ?? []) {
      const left = (indegree.get(nextId) ?? 1) - 1;
      indegree.set(nextId, left);
      if (left === 0) {
        const next = renames.find((row) => row.id === nextId);
        if (next) queue.push(next);
      }
    }
  }
  if (ordered.length !== renames.length) {
    return "Không đổi được vì các rubric đang hoán đổi tên. Đặt một tên trung gian rồi lưu lại.";
  }
  return ordered;
}
