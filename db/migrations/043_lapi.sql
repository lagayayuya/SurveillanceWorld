-- « LAPI », the plate reader, among the shapes (rules/questions.yaml questions@7): the add's board
-- offers it and a badge counts it, but no answer could say it. The constraint of 028 with one more
-- answer; nothing stored changes, and the API before this one never sends it.
ALTER TABLE contributions DROP CONSTRAINT contributions_answer;
ALTER TABLE contributions
    ADD CONSTRAINT contributions_answer CHECK (CASE kind
        WHEN 'verify' THEN answer IS NOT NULL AND answer IN ('present', 'not_found', 'unsure')
        WHEN 'shape' THEN answer IS NOT NULL
            AND answer IN ('dome', 'bullet', 'ptz', 'multi', 'multidome', 'lapi', 'unknown')
        WHEN 'direction' THEN (answer IS NULL AND direction_deg IS NOT NULL)
            OR (answer IS NOT NULL AND answer = 'not_visible' AND direction_deg IS NULL)
        WHEN 'operator' THEN answer IS NOT NULL
            AND answer IN ('public', 'business', 'household', 'unknown')
        WHEN 'height' THEN answer IS NOT NULL
            AND answer IN ('ground', 'first', 'upper', 'unknown')
        WHEN 'tilt' THEN answer IS NOT NULL
            AND answer IN ('horizon', 'slight', 'steep', 'unknown')
        WHEN 'name' THEN answer IS NOT NULL AND char_length(answer) BETWEEN 1 AND 120
        ELSE answer IS NULL END);
