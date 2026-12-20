package id.redy.muse4ai.operator.core

/**
 * Parser/penulis JSON kecil tanpa dependency, supaya parsing respons server
 * bisa defensif (field tambahan diabaikan) dan bisa di-unit-test murni.
 * Nilai hasil parse: Map<String, Any?>, List<Any?>, String, Double,
 * Boolean, atau null.
 */
object Json {

    class ParseException(message: String) : Exception(message)

    fun parse(text: String): Any? {
        val parser = Parser(text)
        parser.skipWhitespace()
        val value = parser.parseValue()
        parser.skipWhitespace()
        if (!parser.atEnd()) throw ParseException("Karakter ekstra sesudah JSON di posisi ${parser.pos}")
        return value
    }

    /** Parse yang tidak pernah melempar; null bila gagal / bukan objek. */
    fun parseObjectOrNull(text: String?): Map<String, Any?>? {
        if (text.isNullOrBlank()) return null
        return try {
            @Suppress("UNCHECKED_CAST")
            parse(text) as? Map<String, Any?>
        } catch (e: Exception) {
            null
        }
    }

    fun stringify(value: Any?): String {
        val sb = StringBuilder()
        writeValue(sb, value)
        return sb.toString()
    }

    private fun writeValue(sb: StringBuilder, value: Any?) {
        when (value) {
            null -> sb.append("null")
            is String -> writeString(sb, value)
            is Boolean -> sb.append(if (value) "true" else "false")
            is Int, is Long -> sb.append(value.toString())
            is Double -> {
                if (value.isFinite() && value == Math.floor(value) && Math.abs(value) < 1e15) {
                    sb.append(value.toLong().toString())
                } else {
                    sb.append(value.toString())
                }
            }
            is Number -> sb.append(value.toString())
            is Map<*, *> -> {
                sb.append('{')
                var first = true
                for ((k, v) in value) {
                    if (v == null && k == null) continue
                    if (!first) sb.append(',')
                    first = false
                    writeString(sb, k.toString())
                    sb.append(':')
                    writeValue(sb, v)
                }
                sb.append('}')
            }
            is Iterable<*> -> {
                sb.append('[')
                var first = true
                for (item in value) {
                    if (!first) sb.append(',')
                    first = false
                    writeValue(sb, item)
                }
                sb.append(']')
            }
            else -> writeString(sb, value.toString())
        }
    }

    private fun writeString(sb: StringBuilder, s: String) {
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                '\b' -> sb.append("\\b")
                '' -> sb.append("\\f")
                else -> {
                    if (c.code < 0x20) {
                        sb.append("\\u")
                        sb.append(c.code.toString(16).padStart(4, '0'))
                    } else {
                        sb.append(c)
                    }
                }
            }
        }
        sb.append('"')
    }

    private class Parser(private val text: String) {
        var pos: Int = 0
            private set

        fun atEnd(): Boolean = pos >= text.length

        fun skipWhitespace() {
            while (pos < text.length && text[pos] in " \t\n\r") pos++
        }

        fun parseValue(): Any? {
            if (atEnd()) throw ParseException("JSON kosong/terpotong")
            return when (val c = text[pos]) {
                '{' -> parseObject()
                '[' -> parseArray()
                '"' -> parseString()
                't' -> expectLiteral("true", true)
                'f' -> expectLiteral("false", false)
                'n' -> expectLiteral("null", null)
                else -> {
                    if (c == '-' || c.isDigit()) parseNumber()
                    else throw ParseException("Karakter tak terduga '$c' di posisi $pos")
                }
            }
        }

        private fun expectLiteral(literal: String, value: Any?): Any? {
            if (!text.regionMatches(pos, literal, 0, literal.length)) {
                throw ParseException("Literal tidak valid di posisi $pos")
            }
            pos += literal.length
            return value
        }

        private fun parseObject(): Map<String, Any?> {
            pos++ // '{'
            val map = LinkedHashMap<String, Any?>()
            skipWhitespace()
            if (!atEnd() && text[pos] == '}') {
                pos++
                return map
            }
            while (true) {
                skipWhitespace()
                if (atEnd() || text[pos] != '"') throw ParseException("Kunci objek harus string di posisi $pos")
                val key = parseString()
                skipWhitespace()
                if (atEnd() || text[pos] != ':') throw ParseException("Diharapkan ':' di posisi $pos")
                pos++
                skipWhitespace()
                map[key] = parseValue()
                skipWhitespace()
                if (atEnd()) throw ParseException("Objek tidak tertutup")
                when (text[pos]) {
                    ',' -> pos++
                    '}' -> {
                        pos++
                        return map
                    }
                    else -> throw ParseException("Diharapkan ',' atau '}' di posisi $pos")
                }
            }
        }

        private fun parseArray(): List<Any?> {
            pos++ // '['
            val list = ArrayList<Any?>()
            skipWhitespace()
            if (!atEnd() && text[pos] == ']') {
                pos++
                return list
            }
            while (true) {
                skipWhitespace()
                list.add(parseValue())
                skipWhitespace()
                if (atEnd()) throw ParseException("Array tidak tertutup")
                when (text[pos]) {
                    ',' -> pos++
                    ']' -> {
                        pos++
                        return list
                    }
                    else -> throw ParseException("Diharapkan ',' atau ']' di posisi $pos")
                }
            }
        }

        private fun parseString(): String {
            pos++ // '"'
            val sb = StringBuilder()
            while (true) {
                if (atEnd()) throw ParseException("String tidak tertutup")
                val c = text[pos++]
                when (c) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (atEnd()) throw ParseException("Escape terpotong")
                        when (val e = text[pos++]) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (pos + 4 > text.length) throw ParseException("Escape \\u terpotong")
                                val hex = text.substring(pos, pos + 4)
                                val code = hex.toIntOrNull(16)
                                    ?: throw ParseException("Escape \\u tidak valid: $hex")
                                pos += 4
                                // Pasangan surrogate ditangani apa adanya: dua
                                // escape berurutan membentuk satu karakter di
                                // String UTF-16, sama seperti parser lain.
                                sb.append(code.toChar())
                            }
                            else -> throw ParseException("Escape tidak valid: \\$e")
                        }
                    }
                    else -> sb.append(c)
                }
            }
        }

        private fun parseNumber(): Double {
            val start = pos
            if (!atEnd() && text[pos] == '-') pos++
            while (!atEnd() && text[pos].isDigit()) pos++
            if (!atEnd() && text[pos] == '.') {
                pos++
                while (!atEnd() && text[pos].isDigit()) pos++
            }
            if (!atEnd() && (text[pos] == 'e' || text[pos] == 'E')) {
                pos++
                if (!atEnd() && (text[pos] == '+' || text[pos] == '-')) pos++
                while (!atEnd() && text[pos].isDigit()) pos++
            }
            val raw = text.substring(start, pos)
            return raw.toDoubleOrNull() ?: throw ParseException("Angka tidak valid: $raw")
        }
    }
}

/** Ambil string pertama yang ada dari beberapa kemungkinan nama field. */
fun Map<String, Any?>.str(vararg keys: String): String? {
    for (key in keys) {
        when (val v = this[key]) {
            is String -> if (v.isNotBlank()) return v
            is Number -> return v.toString()
            is Boolean -> return v.toString()
            else -> Unit
        }
    }
    return null
}

fun Map<String, Any?>.intOrNull(vararg keys: String): Int? {
    for (key in keys) {
        when (val v = this[key]) {
            is Number -> return v.toInt()
            is String -> v.toIntOrNull()?.let { return it }
            else -> Unit
        }
    }
    return null
}

@Suppress("UNCHECKED_CAST")
fun Map<String, Any?>.obj(key: String): Map<String, Any?>? = this[key] as? Map<String, Any?>

/** Daftar objek dari field [keys], atau dari root bila root-nya array. */
@Suppress("UNCHECKED_CAST")
fun extractObjectList(root: Any?, vararg keys: String): List<Map<String, Any?>> {
    val list: List<*>? = when (root) {
        is List<*> -> root
        is Map<*, *> -> {
            var found: List<*>? = null
            for (key in keys) {
                val v = (root as Map<String, Any?>)[key]
                if (v is List<*>) {
                    found = v
                    break
                }
            }
            found
        }
        else -> null
    }
    if (list == null) return emptyList()
    return list.mapNotNull { it as? Map<String, Any?> }
}
