"use client";

type SearchInputProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  span?: 2 | 3 | 4 | 5 | 6 | 8 | 12;
};

export default function SearchInput({
  label,
  placeholder,
  value,
  onChange,
  span = 12,
}: SearchInputProps) {
  return (
    <label className={`field field-span-${span}`}>
      <span className="field-label">{label}</span>
      <input
        autoComplete="off"
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={placeholder}
        type="search"
        value={value}
      />
    </label>
  );
}
