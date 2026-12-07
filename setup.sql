
CREATE DATABASE fairshare;
\c fairshare

DROP TABLE IF EXISTS receipts CASCADE;
DROP TABLE IF EXISTS expenses CASCADE;
DROP TABLE IF EXISTS events CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS travel_groups CASCADE;
DROP TABLE IF EXISTS group_members CASCADE;
DROP TABLE IF EXISTS user_responsibility CASCADE;
DROP TABLE IF EXISTS friends CASCADE;

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL
);

CREATE TABLE travel_groups (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    destination VARCHAR(200),
    start_date DATE,
    end_date DATE,
    starting_budget NUMERIC(10,2) DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE 
);

CREATE TABLE group_members (
    id SERIAL PRIMARY KEY,
    group_id INTEGER NOT NULL REFERENCES travel_groups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(group_id, user_id)
);

CREATE TABLE events (
	id SERIAL PRIMARY KEY,
    travel_groups_id INTEGER NOT NULL REFERENCES travel_groups(id) ON DELETE CASCADE,
	event_name VARCHAR(100),
	category VARCHAR(100),
	total_price FLOAT,
	start_date DATE,
	end_date DATE,
	start_time TIME,
	end_time TIME,
	location VARCHAR(100),
    flight_group_id UUID,
    expense_category VARCHAR(30),
    paid_by INTEGER REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE user_responsibility (
	id SERIAL PRIMARY KEY,
	travel_groups_id INTEGER NOT NULL REFERENCES travel_groups(id) ON DELETE CASCADE,
	trip_name VARCHAR(100),
	cost_name VARCHAR(100),
	category VARCHAR(100),
	username VARCHAR(100),
	price_responsible FLOAT,
	price_paid FLOAT
);

CREATE TABLE expenses (
    id SERIAL PRIMARY KEY,
    event_id INTEGER UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES travel_groups(id),
    description VARCHAR(150) NOT NULL,
    category VARCHAR(30) NOT NULL,
    amount NUMERIC(10,2),
    expense_date DATE,
    paid_by INTEGER REFERENCES users(id) ON DELETE CASCADE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT expenses_valid_details CHECK (
        (event_id IS NULL AND amount IS NOT NULL AND amount > 0
            AND expense_date IS NOT NULL AND paid_by IS NOT NULL)
        OR (event_id IS NOT NULL AND (amount IS NULL OR amount >= 0))
    )
);

CREATE TABLE receipts (
    id SERIAL PRIMARY KEY,
    group_id INTEGER NOT NULL REFERENCES travel_groups(id) ON DELETE CASCADE,
    expense_id INTEGER UNIQUE NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    title VARCHAR(150) NOT NULL,
    category VARCHAR(30) NOT NULL,
    receipt_date DATE NOT NULL,
    paid_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    total NUMERIC(10,2) NOT NULL CHECK (total > 0),
    items JSONB NOT NULL,
    breakdown JSONB NOT NULL,
    photo BYTEA,
    photo_type VARCHAR(30)
);

/* A friends B is the same as B friends A. We just pick one direction. Status is 'pending' or 'accepted' */
CREATE TABLE friends (
	user1 INTEGER NOT NULL REFERENCES users(id),
	user2 INTEGER NOT NULL REFERENCES users(id),
	status VARCHAR(100),
	sender INTEGER NOT NULL REFERENCES users(id),
	recipient INTEGER NOT NULL REFERENCES users(id),

	PRIMARY KEY (user1, user2),
	CHECK (user1 < user2) /* to prevent storing equivalent friendship, we store one direction */
);
