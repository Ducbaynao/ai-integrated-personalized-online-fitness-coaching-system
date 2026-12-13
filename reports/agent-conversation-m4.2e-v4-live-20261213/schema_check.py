"""Fail closed for this version's strict Structured Outputs subset."""


def check_schema(schema):
    counts = {"properties": 0, "chars": 0, "enums": 0, "depth": 0}

    def need(ok):
        if not ok:
            raise ValueError("unsupported structured schema")

    def walk(node, depth):
        need(
            set(node)
            <= {
                "$defs",
                "$ref",
                "title",
                "properties",
                "type",
                "additionalProperties",
                "required",
                "anyOf",
                "items",
                "minLength",
                "maxLength",
                "minimum",
                "maximum",
                "exclusiveMinimum",
                "maxItems",
                "enum",
                "const",
            }
        )
        if "$ref" in node:
            need(node["$ref"].startswith("#/$defs/"))
            walk(schema["$defs"][node["$ref"].split("/")[-1]], depth)
            return
        if "anyOf" in node:
            for child in node["anyOf"]:
                walk(child, depth)
            return
        t = node["type"]
        need(t in ("object", "string", "array", "integer", "number", "null", "boolean"))
        if t in ("object", "array"):
            depth += 1
            counts["depth"] = max(counts["depth"], depth)
            need(depth <= 10)
        if t == "object":
            props = node["properties"]
            need(
                node["additionalProperties"] is False
                and set(props) == set(node["required"])
            )
            counts["properties"] += len(props)
            counts["chars"] += sum(map(len, props))
            for child in props.values():
                walk(child, depth)
        if t == "array":
            walk(node["items"], depth)
        enum = node.get("enum", [])
        size = sum(len(str(x)) for x in enum)
        need(len(enum) <= 250 or size <= 15000)
        counts["enums"] += len(enum)
        counts["chars"] += size + len(str(node.get("const", "")))

    need(schema["type"] == "object" and "anyOf" not in schema)
    counts["chars"] = sum(map(len, schema["$defs"]))
    walk(schema, 0)
    need(
        counts["chars"] <= 120000
        and counts["properties"] <= 5000
        and counts["enums"] <= 1000
    )
    need(
        {"type": "null"}
        in schema["$defs"]["Availability"]["properties"]["weekday"]["anyOf"]
    )
    return counts
