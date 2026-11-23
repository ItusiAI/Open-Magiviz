import { sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

// Some older project rows stored arrays as JSON strings inside a jsonb column.
export function jsonbArrayContents(column: AnyPgColumn): SQL {
  return sql`CASE jsonb_typeof(${column})
    WHEN 'array' THEN ${column}
    WHEN 'string' THEN (${column} #>> '{}')::jsonb
    ELSE '[]'::jsonb END`
}

/**
 * 原子更新 jsonb 数组中第 index 项的若干字段。
 *
 * 为什么必须这么做：webhook 回调是**并发**到达的。
 * 原来的写法是「查出整个数组 → 在 JS 里改掉其中一项 → 把整个数组写回」。
 * 两个回调同时进来时，各自读到的都是旧快照，后写的那次会把先写的结果整个覆盖掉，
 * 结果就是另一张图 / 另一段视频的 URL 凭空消失。
 *
 * 这里把「改一项」下沉到数据库端：整条语句里只对目标下标做 jsonb_set，
 * 其它元素的当前值原样保留，所以并发写入互不覆盖。
 *
 * 数组长度不足时会先把数组补齐到 index + 1（空位补 `{}`），与旧的 JS 逻辑保持一致。
 *
 * @param col   目标 jsonb 数组列
 * @param index 目标下标（0 基）
 * @param patch 要写入该项的字段（同名字段覆盖，其余字段保留）
 */
export function jsonbUpsertArrayElement(
  col: AnyPgColumn,
  index: number,
  patch: Record<string, unknown>
): SQL {
  const patchJson = JSON.stringify(patch)
  return sql`(
    WITH base AS (
      SELECT ${jsonbArrayContents(col)} AS arr
    ),
    padded AS (
      SELECT CASE
        WHEN jsonb_array_length(arr) > ${index}::int THEN arr
        ELSE (
          SELECT COALESCE(jsonb_agg(s.x ORDER BY s.o), '[]'::jsonb)
          FROM (
            SELECT COALESCE(a.e, '{}'::jsonb) AS x, g.i AS o
            FROM generate_series(1, ${index}::int + 1) AS g(i)
            LEFT JOIN LATERAL (
              SELECT t.e
              FROM jsonb_array_elements(arr) WITH ORDINALITY AS t(e, ord)
              WHERE t.ord = g.i
            ) AS a ON TRUE
          ) AS s
        )
      END AS arr
      FROM base
    )
    -- jsonb 的 || 是「右侧优先」：同名 key 由右边的对象决定，
    -- 所以已有元素必须放左边、patch 放右边，才能保证 patch 覆盖旧值。
    SELECT jsonb_set(
      arr,
      ARRAY[${index}::text],
      COALESCE(NULLIF(arr -> (${index}::int), 'null'::jsonb), '{}'::jsonb) || ${patchJson}::jsonb
    )
    FROM padded
  )`
}

/**
 * 原子更新 jsonb 数组中 id 等于指定值的元素；不存在时追加到数组末尾。
 *
 * 首尾帧模式下，_first / _last 两条回调可能并发到达，且目标记录在回调前
 * 还不存在，所以不能按固定下标写。这里让数据库自己按 id 找位置：
 * 找到就原地改，找不到就追加，两条并发回调互不干扰。
 *
 * @param col    目标 jsonb 数组列
 * @param itemId 目标元素的 id（与数组元素里的 `id` 字段比较）
 * @param item   目标元素不存在时要写入的完整对象
 * @param patch  目标元素已存在时要合并进去的字段
 */
export function jsonbUpsertArrayElementById(
  col: AnyPgColumn,
  itemId: string,
  item: Record<string, unknown>,
  patch: Record<string, unknown>
): SQL {
  const itemJson = JSON.stringify(item)
  const patchJson = JSON.stringify(patch)
  return sql`(
    WITH base AS (
      SELECT ${jsonbArrayContents(col)} AS arr
    ),
    matched AS (
      SELECT t.ord - 1 AS idx
      FROM base, LATERAL jsonb_array_elements(base.arr) WITH ORDINALITY AS t(e, ord)
      WHERE t.e->>'id' = ${itemId}
      LIMIT 1
    )
    SELECT CASE
      WHEN (SELECT idx FROM matched) IS NULL THEN
        (SELECT arr FROM base) || ${itemJson}::jsonb
      ELSE
        jsonb_set(
          (SELECT arr FROM base),
          ARRAY[(SELECT idx FROM matched)::text],
          COALESCE((SELECT arr FROM base) -> ((SELECT idx FROM matched)::int), '{}'::jsonb) || ${patchJson}::jsonb
        )
    END
  )`
}
