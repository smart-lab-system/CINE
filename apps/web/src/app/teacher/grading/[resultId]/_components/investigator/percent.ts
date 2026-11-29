/** Định dạng tỷ lệ [0..1] thành chuỗi phần trăm làm tròn, dùng chung trong vùng hồ sơ lỗi. */
export const percentOf = (value: number) => `${Math.round(value * 100)}%`;
