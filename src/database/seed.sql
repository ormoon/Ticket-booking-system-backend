BEGIN;

--  Seed Event
INSERT INTO
    events (id, name, description, starts_at, status)
VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'Winter Music Festival',
        'A sample concert event.',
        NOW () + INTERVAL '30 days',
        'ACTIVE'
    ) ON CONFLICT (id) DO NOTHING;

--  Seed Ticket Tiers
INSERT INTO
    ticket_tiers (
        id,
        event_id,
        name,
        price,
        currency,
        total_quantity,
        available_quantity
    )
VALUES
    (
        '22222222-2222-4222-8222-222222222221',
        '11111111-1111-4111-8111-111111111111',
        'VIP',
        100.00,
        'USD',
        100,
        100
    ),
    (
        '22222222-2222-4222-8222-222222222222',
        '11111111-1111-4111-8111-111111111111',
        'Front Row',
        50.00,
        'USD',
        200,
        200
    ),
    (
        '22222222-2222-4222-8222-222222222223',
        '11111111-1111-4111-8111-111111111111',
        'General Admission',
        10.00,
        'USD',
        1000,
        1000
    ) ON CONFLICT (id) DO NOTHING;

COMMIT;