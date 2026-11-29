"use client";

import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

// Styled select (Radix: keyboard, typeahead, screen readers) for the Facebook page.
export default function FbSelect({
    value,
    onChange,
    options,
    label,
    id,
}: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    label: string;
    id?: string;
}) {
    return (
        <Select.Root value={value} onValueChange={onChange}>
            <Select.Trigger className="fbs-trigger" aria-label={label} id={id}>
                <Select.Value />
                <Select.Icon className="fbs-icon">
                    <ChevronDown size={16} />
                </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
                <Select.Content className="fbs-content" position="popper" sideOffset={6}>
                    <Select.Viewport className="fbs-viewport">
                        {options.map((o) => (
                            <Select.Item key={o.value} value={o.value} className="fbs-item">
                                <Select.ItemText>{o.label}</Select.ItemText>
                                <Select.ItemIndicator className="fbs-check">
                                    <Check size={15} />
                                </Select.ItemIndicator>
                            </Select.Item>
                        ))}
                    </Select.Viewport>
                </Select.Content>
            </Select.Portal>
        </Select.Root>
    );
}
