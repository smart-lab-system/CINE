import { describe, expect, it } from "vitest";
import { planRubricRenames } from "./rubric-rename";

describe("planRubricRenames", () => {
  it("bỏ qua câu không gắn rubric và tên không đổi", () => {
    expect(
      planRubricRenames([
        { rubricId: null, rubricName: "", rubricNameBaseline: "" },
        { rubricId: "a", rubricName: "Tích lớn nhất", rubricNameBaseline: "Tích lớn nhất" },
      ]),
    ).toEqual([]);
  });

  it("trả về lần đổi tên khi tên khác tên đang lưu", () => {
    expect(
      planRubricRenames([
        { rubricId: "a", rubricName: " Tích lớn nhất ", rubricNameBaseline: "dsa:01_largest_product" },
      ]),
    ).toEqual([{ id: "a", name: "Tích lớn nhất", from: "dsa:01_largest_product" }]);
  });

  it("báo câu thiếu tên rubric", () => {
    expect(
      planRubricRenames([{ rubricId: "a", rubricName: "  ", rubricNameBaseline: "Cũ" }]),
    ).toBe("Câu 1: nhập tên rubric.");
  });

  it("không cho một rubric hai tên", () => {
    expect(
      planRubricRenames([
        { rubricId: "a", rubricName: "Một", rubricNameBaseline: "Cũ" },
        { rubricId: "a", rubricName: "Hai", rubricNameBaseline: "Cũ" },
      ]),
    ).toBe("Câu 2: cùng một rubric không thể mang hai tên khác nhau.");
  });

  it("đổi rubric đang nhường tên trước", () => {
    expect(
      planRubricRenames([
        { rubricId: "a", rubricName: "Bar", rubricNameBaseline: "Foo" },
        { rubricId: "b", rubricName: "Baz", rubricNameBaseline: "Bar" },
      ]),
    ).toEqual([
      { id: "b", name: "Baz", from: "Bar" },
      { id: "a", name: "Bar", from: "Foo" },
    ]);
  });

  it("từ chối hoán đổi tên", () => {
    expect(
      planRubricRenames([
        { rubricId: "a", rubricName: "Bar", rubricNameBaseline: "Foo" },
        { rubricId: "b", rubricName: "Foo", rubricNameBaseline: "Bar" },
      ]),
    ).toBe(
      "Không đổi được vì các rubric đang hoán đổi tên. Đặt một tên trung gian rồi lưu lại.",
    );
  });
});
