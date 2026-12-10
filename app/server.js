
const axios = require("axios");
const express = require("express");
const pg = require("pg");
const path = require("path");
const argon2 = require("argon2");
const session = require("express-session");
const pgSession = require("connect-pg-simple")(session);
const crypto = require("crypto");
const { calculate: calculateReceipt } = require("./public/receipt-math");

const app = express();

const port = process.env.PORT || 3000;

app.set("trust proxy", 1);

// Try to find env.json
let fileEnv = {};
try {
	fileEnv = require("../env.json");
} catch (error) {
	if (error.code !== "MODULE_NOT_FOUND") {
		throw error;
	}
}

// We check render environment, fallback our json
const env = {
	user: process.env.DB_USER || fileEnv.user,
	host: process.env.DB_HOST || fileEnv.host,
	database: process.env.DB_NAME || fileEnv.database,
	password: process.env.DB_PASSWORD || fileEnv.password,
	port: Number(process.env.DB_PORT || fileEnv.port || 5432),
	duffel_token: process.env.DUFFEL_TOKEN || fileEnv.duffel_token,
	serpapi_key: process.env.SERPAPI_KEY || fileEnv.serpapi_key,
	session_secret: process.env.SESSION_SECRET || fileEnv.session_secret || "some-secret-123"
};

console.log("Environment");
console.log(env);


const hostname = "localhost";

//const env = require("../env.json");
//const pool = new pg.Pool(env);

// check render
let isRender = Boolean(process.env.DATABASE_URL || process.env.RENDER);

let poolConfig;
if (process.env.DATABASE_URL) {
	// use render
	poolConfig = {
		connectionString: process.env.DATABASE_URL,
		ssl: { rejectUnauthorized: false },
	};
} else {
	poolConfig = {
		user: env.user,
		host: env.host,
		database: env.database,
		password: env.password,
		port: env.port,
		ssl: isRender,
	};
}

console.log("Pool Config");
console.log(poolConfig);

const pool = new pg.Pool(poolConfig);

app.use("/trips/:tripId/receipts", express.json({ limit: "8mb" }));
app.use(express.json());
// Remember the logged-in user on the server.

/*
app.use(session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", maxAge: 24 * 60 * 60 * 1000 }
}));
*/

app.use(session({
    store: new pgSession({
        pool: pool,
        createTableIfMissing: true
    }),
    secret: env.session_secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000
    }
}));

function requireLogin(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({ error: "Please log in" });
    }
    res.set("Cache-Control", "no-store");
    next();
}

app.get("/", (req, res) => {
    res.redirect(req.session.user ? "/dashboard.html" : "/login.html");
});

app.get(["/dashboard.html", "/trips.html", "/trip-details.html", "/receipts.html", "/settings.html"], (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!req.session.user) return res.redirect("/login.html");
    next();
});

app.get("/login.html", (req, res, next) => {
    if (req.session.user) return res.redirect("/dashboard.html");
    next();
});

app.get("/register.html", (req, res, next) => {
    if (req.session.user) return res.redirect("/dashboard.html");
    next();
});

app.use(express.static(path.join(__dirname, "public")));

app.post("/logout", (req, res) => {
    req.session.destroy((error) => {
        if (error) return res.status(500).json({ error: "Could not log out" });
        res.clearCookie("connect.sid");
        res.json({ message: "Logged out" });
    });
});

app.get("/auth/me", requireLogin, (req, res) => {
    res.json(req.session.user);
});

// Dashboard data only includes trips the signed-in user belongs to.
app.get("/api/dashboard", requireLogin, (req, res) => {
  let userId = req.session.user.id;
  let tripQuery = `
        SELECT t.id, t.name, t.destination,
            TO_CHAR(t.start_date, 'YYYY-MM-DD') AS start_date,
            TO_CHAR(t.end_date, 'YYYY-MM-DD') AS end_date,
            ROUND(t.starting_budget * 100) AS budget_cents,
            (SELECT COUNT(*)::integer FROM group_members WHERE group_id=t.id) AS member_count,
            (SELECT COALESCE(SUM(ROUND(amount * 100)), 0)
             FROM expenses WHERE group_id=t.id)
                AS cost_cents
        FROM travel_groups t
        JOIN group_members gm ON gm.group_id=t.id
        WHERE gm.user_id=$1
        ORDER BY t.start_date NULLS LAST, t.id
    `;
  let receiptQuery = `
        SELECT r.group_id, t.name AS trip_name, r.paid_by, r.breakdown,
            u.username AS payer
        FROM receipts r
        JOIN travel_groups t ON t.id=r.group_id
        JOIN users u ON u.id=r.paid_by
        JOIN group_members gm ON gm.group_id=r.group_id AND gm.user_id=$1
        ORDER BY r.id
    `;
  let memberQuery = `
        SELECT DISTINCT u.id, u.username
        FROM users u
        JOIN group_members gm ON gm.user_id=u.id
        WHERE gm.group_id IN (SELECT group_id FROM group_members WHERE user_id=$1)
    `;

  // Receipt expenses retain their itemized splits; all other expenses split equally.
  let expenseQuery = `
        SELECT e.id, e.group_id, t.name AS trip_name, e.paid_by, u.username AS payer,
            ROUND(e.amount * 100) AS amount_cents,
            ARRAY(SELECT user_id FROM group_members WHERE group_id=e.group_id ORDER BY user_id) AS member_ids
        FROM expenses e
        JOIN travel_groups t ON t.id=e.group_id
        LEFT JOIN users u ON u.id=e.paid_by
        WHERE e.group_id IN (SELECT group_id FROM group_members WHERE user_id=$1)
          AND NOT EXISTS (SELECT 1 FROM receipts WHERE expense_id=e.id)
        ORDER BY e.id
    `;

  Promise.all([
    pool.query(tripQuery, [userId]),
    pool.query(receiptQuery, [userId]),
    pool.query(memberQuery, [userId]),
    pool.query(expenseQuery, [userId]),
  ])
    .then((results) => {
      let trips = results[0].rows;
      let receipts = results[1].rows;
      let members = results[2].rows;
      let balances = [];
      let costs = receipts.map(function (receipt) {
        return { ...receipt, source: "receipt" };
      });
      let unassignedExpenses = 0;

      for (let expense of results[3].rows) {
        if (expense.amount_cents === null || (expense.paid_by === null && Number(expense.amount_cents) > 0)) {
          unassignedExpenses++;
          continue;
        }
        let total = Number(expense.amount_cents);
        let memberIds = expense.member_ids;
        if (total <= 0 || !memberIds.length) {
          continue;
        }
        let share = Math.floor(total / memberIds.length);
        let remainder = total % memberIds.length;
        costs.push({
          ...expense,
          source: "expense",
          breakdown: {
            shares: memberIds.map(function (id, index) {
              return {
                userId: id,
                totalCents: share + (index < remainder ? 1 : 0)
              };
            })
          }
        });
      }

      for (let i = 0; i < trips.length; i++) {
        trips[i].budget_cents = Number(trips[i].budget_cents);
        trips[i].cost_cents = Number(trips[i].cost_cents);
      }

      for (let i = 0; i < costs.length; i++) {
        let cost = costs[i];
        let shares = cost.breakdown.shares || [];
        for (let j = 0; j < shares.length; j++) {
          let share = shares[j];
          if (!Number.isSafeInteger(share.totalCents) || share.totalCents <= 0) {
            continue;
          }
          let personId;
          let amount;
          // If you paid, other people's shares are owed to you.
          // If someone else paid, your share is what you owe them.
          if (cost.paid_by === userId && share.userId !== userId) {
            personId = share.userId;
            amount = share.totalCents;
          } else if (cost.paid_by !== userId && share.userId === userId) {
            personId = cost.paid_by;
            amount = -share.totalCents;
          } else {
            continue;
          }

          let balance;
          for (let k = 0; k < balances.length; k++) {
            if (balances[k].user_id === personId) {
              balance = balances[k];
            }
          }
          if (!balance) {
            let username = "Trip member";
            if (personId === cost.paid_by) {
              username = cost.payer;
            }
            for (let k = 0; k < members.length; k++) {
              if (members[k].id === personId) {
                username = members[k].username;
              }
            }
            balance = {
              user_id: personId,
              username: username,
              amount_cents: 0,
              trips: [],
            };
            balances.push(balance);
          }
          balance.amount_cents += amount;
          let listed = false;
          for (let k = 0; k < balance.trips.length; k++) {
            if (balance.trips[k].id === cost.group_id) {
              listed = true;
              if (!balance.trips[k].sources.includes(cost.source)) {
                balance.trips[k].sources.push(cost.source);
              }
            }
          }
          if (!listed) {
            balance.trips.push({
              id: cost.group_id,
              name: cost.trip_name,
              sources: [cost.source],
            });
          }
        }
      }

      let youOwe = 0;
      let owedToYou = 0;
      for (let i = 0; i < balances.length; i++) {
        if (balances[i].amount_cents < 0) {
          youOwe -= balances[i].amount_cents;
        } else {
          owedToYou += balances[i].amount_cents;
        }
      }
      res.json({
        username: req.session.user.username,
        trips: trips,
        balances: balances,
        you_owe_cents: youOwe,
        owed_to_you_cents: owedToYou,
        unassigned_expense_count: unassignedExpenses,
      });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).json({ error: "Could not load dashboard" });
    });
});

app.post("/login", (req, res) => {
    let email = req.body.email;
    let password = req.body.password;
    res.set("Cache-Control", "no-store");

    if (typeof email !== "string" || typeof password !== "string" || email.includes(" ") || email.length < 5 || email.length > 100 || password.length < 8 || password.length > 64) {
        return res.status(400).json({ message: "Invalid email or password" });
    }

    pool.query(`SELECT * FROM users WHERE email = $1`, [email]).then((result) => {
        if (result.rows.length === 0) {
            res.status(200).send({ message: "Account doesn't exist" });
        } else {
            // grabs user info
            let user = result.rows[0];

            // compare inputted password with stored hashed password
            return argon2.verify(user.password, password).then((isMatch) => {
                if (isMatch) {
                    // Remember the user before opening My Trips.
                    req.session.regenerate((error) => {
                        if (error) return res.status(500).json({ message: "Could not log in" });
                        req.session.user = { id: user.id, username: user.username, email: user.email};
                        req.session.save((error) => {
                            if (error) return res.status(500).json({ message: "Could not log in" });
                            res.status(200).json({ message: "Logged in!", loggedIn: true });
                        });
                    });
                } else {
                    res.status(400).json({ message: "Incorrect password!" });
                }
            });
        }

    }).catch((error) => {
        res.status(400).json({ message: "Could not log in" });
    });

});

app.post("/register", (req, res) => {

    const { email, username, password } = req.body;

    // Front end already covers these, this if statement is for curl requests.
    if (typeof email !== "string" || typeof username !== "string" || typeof password !== "string" || username.length < 3 || username.length > 50 || username.includes(" ") || email.length < 5 || email.length > 100 || email.includes(" ") || !email.includes("@") || !email.includes(".") || password.length < 8 || password.length > 64) {
        return res.status(400).json({
            message: "Invalid Input"
        });
    }


    argon2.hash(password).then((hashedPassword) =>  {
        pool.query(
        `INSERT INTO users(username, email, password)
            VALUES($1, $2, $3)
            RETURNING *`,
        [username, email, hashedPassword]
        ).then((result) => {
            return res.status(200).json({
                message: "Account Successfully Created!"
            });
        }).catch((error) => {
            console.log(error);
            if (error.detail?.includes('email')) {
            return res.status(400).json({
                message: "Account with this email already exists!"
                })
            }
            else if (error.detail?.includes('username')) {
                return res.status(400).json({
                message: "Account with this username already exists!"
                })
            }
            else {
                return res.status(400).json({
                message: "Database side error!"
            })
            }
        });
    });
});


app.post("/account/username", requireLogin, (req, res) => {
  let userId = req.session.user.id;
  const username = req.body?.username;

  if (typeof username !== "string" || username.length < 3 || username.length > 50 || username.includes(" ")){
        return res.status(400).json({
            message: "Invalid Input"
        });
  };

  pool.query(
        `UPDATE users
        SET USERNAME = $1
        WHERE id = $2
        RETURNING id, username`,
        [username, userId]
        ).then((result) => {
          req.session.user.username = result.rows[0].username;
          return res.status(200).json({
              message: "Changes Saved!"
            });
        }).catch((error) => {
            console.log(error);
            if (error.detail?.includes('username')) {
                return res.status(400).json({
                message: "Account with this username already exists!"
                })
            }
            else {
                return res.status(400).json({
                message: "Database side error!"
            })};

        });
});

app.post("/account/password", requireLogin, (req, res) => {
  let userId = req.session.user.id;

  const newPassword = req.body?.newPassword;
  const currentPassword = req.body?.currentPassword;

  if (typeof currentPassword !== "string" || currentPassword.length < 8 || currentPassword.length > 64 || typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 64) {
    return res.status(400).json({
            message: "Invalid Input"
        });
  };

  pool.query(
    `SELECT password
    FROM users
    WHERE id = $1`,[userId]
  ).then((result) => {

    const currentPasswordHash = result.rows[0].password;


    // Compars new passwords hash with current stored passwords hash
    return argon2.verify(currentPasswordHash, currentPassword).then((isMatch) => {
      if (!isMatch) {
        return res.status(400).json({
          message: "Current password is incorrect!"
        });
      };
      return argon2.hash(newPassword).then((newHashedPassword) => {
        return pool.query(
          `UPDATE users
          SET password = $1
          WHERE id = $2`,
          [newHashedPassword, userId]
        ).then(() => {
          return res.status(200).json({
            message: "Password Updated!"
          });
        });
      });
    });
  }).catch((error)=>{
      console.log(error);
      return res.status(500).json({
        message: "Database side error!"
      });
    });
});

app.post("/account/addFriends", requireLogin, async (req, res) => {
	let userId = req.session.user.id;

		// maybe add a check if you are friending yoruself
	let friendInput = req.body?.friendInput;
	if (friendInput === undefined || friendInput.length === 0) {
		return res.status(400).json({
			message: "Invalid input"
		});
	}
	let selectSql = `SELECT id FROM users WHERE email=($1)`;
	let selectValues = [friendInput];

	let friendId;
	try {
		let result = await pool.query(selectSql, selectValues);
		if (result.rowCount === 0) {
			return res.status(400).json({
				message: "Email doesn't exist"
			});
		}
		friendId = result.rows[0]["id"];
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

	let checkFriendsSql = `
		SELECT status
		FROM friends
		WHERE (user1=($1) AND user2=($2))`;
	let checkFriendsValue = [userId, friendId].sort();
	try {
		let result = await pool.query(checkFriendsSql, checkFriendsValue);
		if (result.rowCount !== 0) {
			console.log(result);
			let friendStatus = result.rows[0]["status"];
			if (friendStatus === "accepted") {
				return res.status(400).json({
					message: "You are already friends"
				});
			} else {
				return res.status(400).json({
					message: "Friendship status is currently: " + friendStatus
				});
			}
		}
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

	let insertSql = `
		INSERT INTO friends(user1, user2, status, sender, recipient)
		VALUES($1, $2, 'pending', $3, $4)`;
	let insertValues = [userId, friendId].sort();
	insertValues.push(userId, friendId);

	try {
		await pool.query(insertSql, insertValues);
		return res.status(200).json({
			message: "Friend Request Sent"
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}
});

app.get("/account/getFriends", requireLogin, async (req, res) => {
	console.log("HERE getFriends");
	let userId = req.session.user.id;

	let getFriendsSql = `
	SELECT CASE WHEN user1=($1) THEN user2 ELSE user1 END AS id
	FROM friends WHERE ((user1=($1) OR user2=($1)) AND status='accepted')
	`;
	let getFriendsValues = [userId];

	let friends = [];
	try {
		let result = await pool.query(getFriendsSql, getFriendsValues);
		if (result.rowCount === 0) {
			return res.status(200).json({
				message: "Success",
				contents: result.rows
			});
		}
		let contents = result.rows;
		for (let [key, value] of Object.entries(contents)) {
			friends.push(value["id"]);
		}

	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

	let getFriendsInfoSql = `SELECT id, username, email FROM users WHERE id=ANY($1)`;
	let getFriendsInfoValues = [friends];

	try {
		let result = await pool.query(getFriendsInfoSql, getFriendsInfoValues);
		console.log(result.rows);
		return res.status(200).json({
			message: "Success",
			contents: result.rows
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

});

app.get("/account/getFriendRequests", requireLogin, async (req, res) => {
	let userId = req.session.user.id;

	let getFriendsSql = `SELECT sender FROM friends WHERE (recipient=($1) AND status='pending')`;
	let getFriendsValues = [userId];

	let friends = [];
	try {
		let result = await pool.query(getFriendsSql, getFriendsValues);
		console.log(result);
		console.log(result.rows);
		if (result.rowCount === 0) {
			return res.status(200).json({
				message: "Success",
				contents: result.rows
			});
		}
		let contents = result.rows;
		for (let [key, value] of Object.entries(contents)) {
			friends.push(value["sender"]);
		}

	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}
	console.log(friends);

	let getFriendsInfoSql = `SELECT id, username, email FROM users WHERE id=ANY($1)`;
	let getFriendsInfoValues = [friends];

	try {
		let result = await pool.query(getFriendsInfoSql, getFriendsInfoValues);
		console.log(result);
		return res.status(200).json({
			message: "Success",
			contents: result.rows
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}
});

app.post("/account/acceptFriendRequest", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	let friendId = req.body.id;
	console.log(userId, friendId);

	let acceptFriendSql = `
	UPDATE friends SET status='accepted'
	WHERE user1=($1) AND user2=($2)`;
	let acceptFriendValues = [userId, friendId].sort();

	try {
		await pool.query(acceptFriendSql, acceptFriendValues);
		return res.status(200).json({
			message: "Success"
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}
});

app.post("/account/declineFriendRequest", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	let friendId = req.body.id;

	let deleteFriendSql = `
	DELETE FROM friends
	WHERE (user1=($1) AND user2=($2) and status='pending')`;
	let deleteFriendValues = [userId, friendId].sort();
	console.log(deleteFriendValues);

	try {
		await pool.query(deleteFriendSql, deleteFriendValues);
		return res.status(200).json({
			message: "Success"
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}
});

// Create a new trip
app.post("/trips", requireLogin, async (req, res) => {
    let name = req.body.name;
    let destination = req.body.destination;
    let startDate = req.body.startDate;
    let endDate = req.body.endDate;
    let budget = req.body.budget;
    let members = req.body.members;
    let userId = req.session.user.id;

    if (typeof name !== "string" ||
        name.trim() === "" ||
        name.length > 100 ||
        typeof destination !== "string" ||
        destination.trim() === "" ||
        destination.length > 200 ||
        !Number.isInteger(userId) ||
        userId < 1 ||
        !Number.isFinite(budget) ||
        budget < 0 ||
        budget > 99999999.99 ||
        !Array.isArray(members) ||
        members.some(function (username) {
            return typeof username !== "string" || username.trim() === "" || username.length > 50;
        })) {
        res.status(400).json({ error: "Invalid trip information" });
        return;
    }

    // Check that both dates are valid
    function validDate(value) {
        if (typeof value !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }

        let date = new Date(value + "T00:00:00Z");
        return !isNaN(date.getTime()) && date.toISOString().substring(0, 10) === value;
    }

    if (!validDate(startDate) ||
        !validDate(endDate) ||
        endDate < startDate) {
        res.status(400).json({ error: "Invalid trip dates" });
        return;
    }

    let client;

    try {
        client = await pool.connect();
        await client.query("BEGIN");

        // Check that the creator exists
        let creator = await client.query(
            "SELECT id FROM users WHERE id = $1",
            [userId]
        );

        if (creator.rows.length === 0) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "User not found" });
            return;
        }

        // Find all selected group members
        let memberIds = [userId];

        for (let i = 0; i < members.length; i++) {
            let username = members[i].trim();

            let result = await client.query(
                "SELECT id FROM users WHERE username = $1",
                [username]
            );

            if (result.rows.length === 0) {
                await client.query("ROLLBACK");
                res.status(400).json({
                    error: "User not found: " + username
                });
                return;
            }

            let memberId = result.rows[0].id;

            if (!memberIds.includes(memberId)) {
                memberIds.push(memberId);
            }
        }

        // Create the trip
        let tripResult = await client.query(
            `INSERT INTO travel_groups
             (name, destination, start_date, end_date,
              starting_budget, created_by)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [
                name.trim(),
                destination.trim(),
                startDate,
                endDate,
                budget,
                userId
            ]
        );

        let tripId = tripResult.rows[0].id;

        // Add the creator and selected members
        for (let i = 0; i < memberIds.length; i++) {
            await client.query(
                `INSERT INTO group_members (group_id, user_id)
                 VALUES ($1, $2)`,
                [tripId, memberIds[i]]
            );
        }

        await client.query("COMMIT");

        res.status(200).json({ tripId: tripId });

    } catch (error) {
        if (client) {
            await client.query("ROLLBACK");
        }

        console.log(error);
        res.status(500).json({ error: "Could not create trip" });

    } finally {
        if (client) {
            client.release();
        }
    }
});

// Get trips for a user
app.get("/trips", requireLogin, (req, res) => {
    let userId = req.session.user.id;

    if (!Number.isInteger(userId) || userId < 1) {
        res.status(400).json({ error: "Invalid user" });
        return;
    }

    let sql = `
        SELECT
            travel_groups.id,
            travel_groups.name,
            travel_groups.destination,
            TO_CHAR(travel_groups.start_date, 'YYYY-MM-DD') AS start_date,
            TO_CHAR(travel_groups.end_date, 'YYYY-MM-DD') AS end_date,
            travel_groups.starting_budget,
            COUNT(group_members.user_id)::INTEGER AS member_count
        FROM travel_groups
        JOIN group_members
            ON travel_groups.id = group_members.group_id
        WHERE travel_groups.id IN (
            SELECT group_id
            FROM group_members
            WHERE user_id = $1
        )
        GROUP BY travel_groups.id
        ORDER BY travel_groups.start_date NULLS LAST,
                 travel_groups.id
    `;

    pool.query(sql, [userId])
    .then(function (result) {
        res.status(200).json({ rows: result.rows });
    })
    .catch(function (error) {
        console.log(error);
        res.status(500).json({ error: "Could not load trips" });
    });
});

// Add a member to an existing trip
app.post("/trips/:id/members", requireLogin, async (req, res) => {
    let tripId = Number(req.params.id);
    let username = req.body.username;
    let userId = req.session.user.id;

    if (!Number.isInteger(tripId) || tripId < 1 ||
        !Number.isInteger(userId) || userId < 1 ||
        typeof username !== "string" ||
        username.trim() === "" ||
        username.length > 50) {
        res.status(400).json({ error: "Invalid information" });
        return;
    }

    try {
        // Check if the current user created the trip
        let trip = await pool.query(
            "SELECT id FROM travel_groups WHERE id = $1 AND created_by = $2",
            [tripId, userId]
        );

        if (trip.rows.length === 0) {
            res.status(403).json({
                error: "Only the trip creator can add members"
            });
            return;
        }

        // Find the user by username
        let user = await pool.query(
            "SELECT id FROM users WHERE username = $1",
            [username.trim()]
        );

        if (user.rows.length === 0) {
            res.status(404).json({
                error: "User not found"
            });
            return;
        }

        let memberId = user.rows[0].id;

        // Add the user to the trip
        let result = await pool.query(
            `INSERT INTO group_members (group_id, user_id)
             VALUES ($1, $2)
             ON CONFLICT (group_id, user_id) DO NOTHING
             RETURNING user_id`,
            [tripId, memberId]
        );

        if (result.rows.length === 0) {
            res.status(409).json({
                error: "User is already a member of this trip"
            });
            return;
        }

        res.status(200).json({
            message: "Member added successfully"
        });

    } catch (error) {
        console.log(error);
        res.status(500).json({
            error: "Could not add member"
        });
    }
});

// Save an event change and its linked expense in the same transaction.
async function saveEventWithExpense(sql, values, existingClient = null) {
    let client = existingClient || await pool.connect();
    try {
        if (!existingClient) await client.query("BEGIN");
        let statement = sql.trim().replace(/;$/, "");
        if (!/\bRETURNING\s+id\b/i.test(statement)) {
            statement += " RETURNING id";
        }
        let result = await client.query(statement, values);
        let eventIds = result.rows.map(function (row) {
            return row.id;
        });

        if (eventIds.length) {
            // A receipt owns the actual cost once it is attached to an event.
            await client.query(
                `UPDATE events e SET total_price=r.total, paid_by=r.paid_by, expense_category=r.category
                 FROM expenses x JOIN receipts r ON r.expense_id=x.id
                 WHERE x.event_id=e.id AND e.id=ANY($1::int[])`,
                [eventIds]
            );
            await client.query(
                `INSERT INTO expenses
                    (event_id, group_id, description, category, amount, expense_date, paid_by, created_by)
                 SELECT events.id, events.travel_groups_id, COALESCE(events.event_name, 'Itinerary event'),
                        COALESCE(events.expense_category, CASE LOWER(events.category)
                            WHEN 'flight' THEN 'Transportation'
                            WHEN 'hotel' THEN 'Lodging'
                            ELSE 'Activities'
                        END),
                        events.total_price::NUMERIC(10,2), events.start_date, events.paid_by, travel_groups.created_by
                 FROM events JOIN travel_groups ON travel_groups.id = events.travel_groups_id
                 WHERE events.id = ANY($1::int[])
                   AND LOWER(events.category) IN ('flight','hotel','excursion','activity','activities')
                 ON CONFLICT (event_id) DO UPDATE SET
                    group_id = EXCLUDED.group_id,
                    description = EXCLUDED.description,
                    category = EXCLUDED.category,
                    amount = EXCLUDED.amount,
                    expense_date = EXCLUDED.expense_date,
                    paid_by = EXCLUDED.paid_by
                 WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE expense_id=expenses.id)`,
                [eventIds]
            );
            await client.query(
                `DELETE FROM expenses WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE expense_id=expenses.id) AND event_id IN
                 (SELECT id FROM events WHERE id = ANY($1::int[])
                  AND (category IS NULL OR LOWER(category) NOT IN ('flight','hotel','excursion','activity','activities')))`,
                [eventIds]
            );
        }
        if (!existingClient) await client.query("COMMIT");
        return result;
    } catch (error) {
        if (!existingClient) await client.query("ROLLBACK");
        throw error;
    } finally {
        if (!existingClient) client.release();
    }
}

// Planned events may not have a price yet. Keep unknown distinct from free.
function optionalEventPrice(value) {
    if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
        return null;
    }
    if ((typeof value !== "number" && typeof value !== "string") ||
        (typeof value === "string" && !/^\d{1,8}(\.\d{1,2})?$/.test(value.trim()))) {
        throw new Error("Enter a valid price, or leave it blank if unknown.");
    }
    let amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0 || amount > 99999999.99) {
        throw new Error("Price must be zero or more, or left blank if unknown.");
    }
    return amount;
}

function eventTimeError(startDate, endDate, startTime, endTime) {
    if (startTime === null && endTime === null) return "";
    let clock = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    if (typeof startTime !== "string" || typeof endTime !== "string" || !clock.test(startTime) || !clock.test(endTime)) {
        return "Enter both a start and an end time, or leave both blank.";
    }
    if (startDate === endDate && endTime <= startTime) {
        return "End time must be after start time on the same day.";
    }
    return "";
}

app.post("/addEvent", requireLogin, async (req, res) => {
    let userId = req.session.user.id;

    if (!Number.isInteger(userId) || userId < 1) {
        res.status(400).json({ error: "Invalid user" });
        return;
    }

    let tripId = req.body.tripId;
    let eventName = req.body.eventName;
    let eventCategory = req.body.eventCategory;
    let eventTotalPrice;
    try {
        eventTotalPrice = optionalEventPrice(req.body.eventTotalPrice);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
    let eventStartDate = req.body.eventStartDate;
    let eventEndDate = req.body.eventEndDate;
    let startTime = req.body.eventStartTime || null;
    let endTime = req.body.eventEndTime || null;
    let eventLocation = req.body.eventLocation;

    let preventDuplicate = req.body.preventDuplicate === true;
    if (preventDuplicate && eventTotalPrice !== null &&
        (!Number.isFinite(eventTotalPrice) || eventTotalPrice < 0)) {
        return res.status(400).json({ error: "Invalid travel price." });
    }

    let timeError = eventTimeError(eventStartDate, eventEndDate, startTime, endTime);
    if (timeError) return res.status(400).json({ error: timeError });

    console.log(tripId, eventName, eventCategory, eventTotalPrice, eventStartDate, eventEndDate, eventLocation);

    // First we have to make the relevant DB for events, that goes in setup.sql
	// Then we will have to do an insert, maybe validation and error handling
	//

    let sql = `
       INSERT INTO events(travel_groups_id, event_name, category, total_price, start_date, end_date, location, start_time, end_time)
	SELECT id, $2::text, $3::text, $4::float, $5::date, $6::date, $7::text, $8::time, $9::time
	FROM travel_groups
	WHERE id = $1
	  AND $5::date >= start_date
	  AND $6::date BETWEEN $5::date AND end_date
	`;

    let values = [tripId, eventName, eventCategory, eventTotalPrice,
	    eventStartDate, eventEndDate, eventLocation, startTime, endTime];

    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        // Lock this trip while saving so repeat requests cannot insert twice.
        if (preventDuplicate) {
            let trip = await client.query(
                `SELECT id FROM travel_groups WHERE id=$1 AND EXISTS
                 (SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2)
                 FOR UPDATE`, [tripId, userId]);
            if (trip.rows.length === 0) {
                await client.query("ROLLBACK");
                return res.status(403).json({ error: "You must be a trip member." });
            }
            let existing = await client.query(
                `SELECT id FROM events WHERE travel_groups_id=$1 AND event_name=$2 AND category=$3
                 AND total_price IS NOT DISTINCT FROM $4::float
                 AND start_date=$5::date AND end_date=$6::date
                 AND location IS NOT DISTINCT FROM $7::text
                 AND start_time IS NOT DISTINCT FROM $8::time
                 AND end_time IS NOT DISTINCT FROM $9::time`, values);
            if (existing.rows.length > 0) {
                await client.query("COMMIT");
                return res.json({ message: "Event added successfully", alreadyAdded: true });
            }
        }
	let result = await saveEventWithExpense(sql, values, client);
	if (result.rowCount === 0) {
        await client.query("ROLLBACK");
		return res.status(400).json({ error: "Event dates must be within the trip dates." });
	}
    await client.query("COMMIT");
	res.status(200).json({
		message: "Event added successfully"
	});
    } catch (error) {
        if (client) await client.query("ROLLBACK");
	console.log(error);
	res.status(400).json({
		message: "Database problem"
	});
    } finally {
        if (client) client.release();
    }
});

app.get("/loadEvents", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	let tripId = req.query.tripId;
	if (!Number.isInteger(userId) || userId < 1) {
		res.status(400).json({ error: "Invalid user" });
		return;
	}

	let sql = `SELECT
			id,
		      event_name,
			category,
			total_price,
			TO_CHAR(start_date, 'YYYY-MM-DD') as start_date,
			TO_CHAR(end_date, 'YYYY-MM-DD') as end_date,
			TO_CHAR(start_time, 'HH24:MI') as start_time,
			TO_CHAR(end_time, 'HH24:MI') as end_time,
			location
		   FROM events WHERE travel_groups_id=($1)`;
	let values = [tripId];

	try {
		let result = await pool.query(sql, values);
		res.status(200).json({
			message: "Events loaded successfully",
			result: result.rows
		});
	} catch (error) {
		console.log(error);
		res.status(400).json({
			message: "Database problem"
		});
	}
});

app.post("/deleteEvent", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	if (!Number.isInteger(userId) || userId < 1) {
		res.status(400).json({ error: "Invalid user" });
		return;
	}

	let tripId = req.body.tripId;
	let eventId = req.body.eventId;

	let sql = `DELETE FROM events WHERE (id=($1) AND travel_groups_id=($2))`;
	let values = [eventId, tripId];

	try {
		await pool.query(sql, values);
		res.status(200).json({
			message: "Event deleted successfully"
		});
	} catch (error) {
		console.log(error);
		res.status(400).json({
			message: "Database problem"
		});
	}
});

app.post("/editEvent", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	if (!Number.isInteger(userId) || userId < 1) {
		res.status(400).json({ error: "Invalid user" });
		return;
	}

	let tripId = req.body.tripId;
	let eventId = req.body.eventId;
	let eventName = req.body.eventName;
	let eventCategory= req.body.eventCategory;
	let startDate = req.body.startDate;
	let endDate = req.body.endDate;
	let startTime = req.body.startTime || null;
	let endTime = req.body.endTime || null;
	let eventLocation = req.body.eventLocation;
    let price;
    try {
        price = optionalEventPrice(req.body.price);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }

	let timeError = eventTimeError(startDate, endDate, startTime, endTime);
	if (timeError) return res.status(400).json({ error: timeError });

	let sql = `
		UPDATE events
		SET
		event_name=($1),
		category=($2),
		start_date=($3),
		end_date=($4),
		location=($5),
		total_price=($6),
		start_time=($9),
		end_time=($10)
		WHERE (id=($7) AND travel_groups_id=($8))
		  AND EXISTS (
			SELECT 1 FROM travel_groups
			WHERE id = $8
			  AND $3::date >= start_date
			  AND $4::date BETWEEN $3::date AND end_date
		  )
	`;

	let values = [
		eventName,
		eventCategory,
		startDate,
		endDate,
		eventLocation,
		price,
		eventId,
		tripId,
		startTime,
		endTime
	];

	try {
		let result = await saveEventWithExpense(sql, values);
		if (result.rowCount === 0) {
			return res.status(400).json({ error: "Event dates must be within the trip dates." });
		}
		res.status(200).json({
			message: "Event edited successfully"
		});
	} catch (error) {
		console.log(error);
		res.status(400).json({
			message: "Database problem"
		});
	}
});

app.post("/populateMembers", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	if (!Number.isInteger(userId) || userId < 1) {
		res.status(400).json({ error: "Invalid user" });
		return;
	}

	let tripId = req.body.tripId;

	let sql = `
	SELECT u.*
	FROM group_members gm
	INNER JOIN users u
		ON gm.user_id = u.id
	WHERE gm.group_id=($1)
	`;

	let values = [tripId];

	try {
		let result = await pool.query(sql, values);
		res.status(200).json({
			message: "Members retrieved successfully",
			contents: result.rows
		});
	} catch (error) {
		console.log(error);
		res.status(400).json({
			message: "Database problem"
		});
	}
});

app.post("/inviteMember", requireLogin, async (req, res) => {
	/*
	let userId = req.session.user.id;
	if (!Number.isInteger(userId) || userId < 1) {
		res.status(400).json({ error: "Invalid user" });
		return;
	}
	let tripId = req.body.tripId;
	let email = req.body.email;
	let code = req.body.code;

	*/
	try {
		res.status(200).json({
			message: "Member invited successfully"
		});
	} catch (error) {
		res.status(400).json({
			message: "Database problem"
		});
	};
});

// Travel searches use the same membership rules as the trip list.
async function requireTripMember(req, res, next) {
    try {
        const result = await pool.query(
            "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2",
            [req.params.tripId, req.session.user.id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Trip not found" });
        }
        next();
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: "Database error" });
    }
}

function formatDate(date) {
  if (typeof date === "string") {
    return date.substring(0, 10);
  }

  return date.toISOString().substring(0, 10);
}

function getFlightSlice(slice) {
  let segments = slice.segments;

  let firstSegment = segments[0];
  let lastSegment = segments[segments.length - 1];

  let airline = "";

  if (firstSegment.operating_carrier) {
    airline = firstSegment.operating_carrier.name;
  }

  let flightNumber = "";

  if (
    firstSegment.operating_carrier &&
    firstSegment.operating_carrier.iata_code
  ) {
    flightNumber += firstSegment.operating_carrier.iata_code;
  }

  if (firstSegment.operating_carrier_flight_number) {
    flightNumber += firstSegment.operating_carrier_flight_number;
  }

  return {
    airline: airline,
    flight_number: flightNumber,
    origin: firstSegment.origin.iata_code,
    destination: lastSegment.destination.iata_code,
    departing_at: firstSegment.departing_at,
    arriving_at: lastSegment.arriving_at,
    duration: slice.duration,
    stops: segments.length - 1,
  };
}

// Shared expense data for Overview and Expenses; event costs are already stored here.
let tripExpenseQuery = `
    SELECT expenses.id, expenses.event_id,
        expenses.description,
        (LOWER(events.category) = 'flight' AND events.event_name LIKE '% Outbound: %') AS is_total_fare,
        (events.flight_group_id IS NOT NULL) AS is_linked_flight,
        expenses.category, expenses.amount,
        TO_CHAR(expenses.expense_date, 'YYYY-MM-DD') AS expense_date,
        COALESCE(users.username, 'Not recorded') AS paid_by_username, expenses.paid_by,
        CASE WHEN expenses.event_id IS NULL THEN 'expense' ELSE 'event' END AS source,
        (SELECT id FROM receipts WHERE expense_id = expenses.id) AS receipt_id
    FROM expenses
    LEFT JOIN users ON users.id = expenses.paid_by
    LEFT JOIN events ON events.id = expenses.event_id
    WHERE expenses.group_id = $1
      AND (LOWER(events.category) = 'flight' AND expenses.amount = 0
           AND events.event_name LIKE '% Return: %') IS NOT TRUE
    ORDER BY expense_date DESC NULLS LAST, source, expenses.id DESC
`;

app.get(
  "/api/trips/:tripId/overview",
  requireLogin,
  requireTripMember,
  (req, res) => {
    let tripId = req.params.tripId;

    let tripQuery = `
        SELECT
            travel_groups.id,
            travel_groups.name,
            travel_groups.destination,
            travel_groups.start_date,
            travel_groups.end_date,
            travel_groups.starting_budget,
            COUNT(DISTINCT group_members.user_id)::INTEGER AS member_count
        FROM travel_groups
        LEFT JOIN group_members
            ON travel_groups.id = group_members.group_id
        WHERE travel_groups.id = $1
        GROUP BY travel_groups.id
    `;

    let eventQuery = `
        SELECT
            id,
            event_name,
            category,
            total_price,
            start_date,
            end_date,
            location
        FROM events
        WHERE travel_groups_id = $1
        ORDER BY start_date, id
    `;

    Promise.all([
      pool.query(tripQuery, [tripId]),
      pool.query(eventQuery, [tripId]),
      pool.query(tripExpenseQuery, [tripId]),
    ])
      .then((results) => {
        let tripResult = results[0];
        let eventResult = results[1];

        if (tripResult.rows.length == 0) {
          res.status(404);
          res.json({ error: "Trip not found" });
          return;
        }

        let trip = tripResult.rows[0];
        let events = eventResult.rows;
        let expenses = results[2].rows;

        let totalSpent = 0;

        for (let i = 0; i < expenses.length; i++) {
          totalSpent += Math.round(Number(expenses[i].amount) * 100);
        }

        let startingBudget = Math.round(Number(trip.starting_budget) * 100);
        let remainingBudget = (startingBudget - totalSpent) / 100;
        totalSpent = totalSpent / 100;

        res.json({
          trip: trip,
          total_spent: totalSpent,
          remaining_budget: remainingBudget,
          events: events,
          expenses: expenses,
        });
      })
      .catch((error) => {
        console.log(error);

        res.status(500);
        res.json({ error: "Database error" });
      });
  },
);

app.get("/api/trips/:tripId", requireLogin, requireTripMember, (req, res) => {
  let tripId = req.params.tripId;

  pool
    .query(
      `SELECT
        travel_groups.id,
        travel_groups.name AS trip_name,
        travel_groups.destination,
        travel_groups.start_date,
        travel_groups.end_date,
        COUNT(group_members.user_id)::INTEGER AS member_count
      FROM travel_groups
      JOIN group_members
        ON travel_groups.id = group_members.group_id
      WHERE travel_groups.id = $1
      GROUP BY travel_groups.id`,
      [tripId],
    )
    .then((result) => {
      if (result.rows.length === 0) {
        res.status(404);
        res.json({
          error: "Trip not found",
        });
        return;
      }

      res.json(result.rows[0]);
    })
    .catch((error) => {
      console.log(error);

      res.status(500);
      res.json({
        error: "Database error",
      });
    });
});

// Preserve the local departure/arrival clocks supplied by the flight API.
// Converting through Date would shift these times into the server's time zone.
function flightDateTime(value) {
    if (typeof value !== "string") {
        throw new Error("Flight departure and arrival times are required. Search again before adding the flight.");
    }
    let match = value.match(/^(\d{4}-\d{2}-\d{2})T([0-2]\d:[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/);
    if (!match || Number(match[2].slice(0, 2)) > 23) {
        throw new Error("Invalid flight date or time.");
    }
    let parsed = new Date(match[1] + "T00:00:00Z");
    if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== match[1]) {
        throw new Error("Invalid flight date.");
    }
    return { date: match[1], time: match[2] };
}

app.post("/api/trips/:tripId/flights", requireLogin, requireTripMember, async (req, res) => {
    let tripId = req.params.tripId;
    let { airline, price, outboundRoute, returnRoute, outbound, returning } = req.body || {};
    if (typeof airline !== "string" || !airline.trim() ||
        typeof outboundRoute !== "string" || !outboundRoute.trim() ||
        (returnRoute != null && (typeof returnRoute !== "string" || !returnRoute.trim())) ||
        !Number.isFinite(price) || price < 0 || price > 99999999.99) {
        return res.status(400).json({ error: "Flight details are missing or invalid." });
    }

    let outboundName = airline + " Outbound: " + outboundRoute;
    let returnName = returnRoute ? airline + " Return: " + returnRoute : null;
    let departure;
    let arrival;
    let returnDeparture;
    let returnArrival;
    try {
        departure = flightDateTime(outbound && outbound.departing_at);
        arrival = flightDateTime(outbound && outbound.arriving_at);
        if (returnName) {
            returnDeparture = flightDateTime(returning && returning.departing_at);
            returnArrival = flightDateTime(returning && returning.arriving_at);
        }
        if (outboundName.length > 100 || (returnName && returnName.length > 100)) {
            throw new Error("Flight name is too long.");
        }
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }

    // Save both flight legs and their API times together; charge the fare once.
    let sql = `
        INSERT INTO events
            (travel_groups_id, event_name, category, total_price, start_date, end_date, location, start_time, end_time, flight_group_id)
        SELECT id, $2::text, 'Flight', $3::float, $7::date, $8::date, $4::text, $9::time, $10::time, $15::uuid
        FROM travel_groups
        WHERE id=$1 AND $7::date BETWEEN start_date AND end_date
          AND ($5::text IS NULL OR $11::date BETWEEN start_date AND end_date)
        UNION ALL
        SELECT id, $5::text, 'Flight', 0, $11::date, $12::date, $6::text, $13::time, $14::time, $15::uuid
        FROM travel_groups
        WHERE id=$1 AND $7::date BETWEEN start_date AND end_date
          AND $11::date BETWEEN start_date AND end_date AND $5::text IS NOT NULL
    `;
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        await client.query("SELECT id FROM travel_groups WHERE id=$1 FOR UPDATE", [tripId]);
        let values = [
            tripId,
            outboundName,
            price,
            outboundRoute,
            returnName,
            returnRoute || null,
            departure.date,
            arrival.date,
            departure.time,
            arrival.time,
            returnDeparture ? returnDeparture.date : null,
            returnArrival ? returnArrival.date : null,
            returnDeparture ? returnDeparture.time : null,
            returnArrival ? returnArrival.time : null
        ];
        let existing = await client.query(
            `SELECT id FROM events WHERE travel_groups_id=$1 AND event_name=$2 AND category='Flight'
             AND total_price=$3 AND location=$4 AND start_date=$7::date AND end_date=$8::date
             AND start_time=$9::time AND end_time=$10::time
             AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM events AS r
                 WHERE r.travel_groups_id=$1 AND r.event_name=$5 AND r.category='Flight'
                   AND r.total_price=0 AND r.location=$6 AND r.start_date=$11::date AND r.end_date=$12::date
                   AND r.start_time=$13::time AND r.end_time=$14::time))`,
            values
        );
        if (existing.rows.length) {
            await client.query("COMMIT");
            return res.json({ message: "Event added successfully", alreadyAdded: true });
        }
        let result = await saveEventWithExpense(sql, [...values, returnName ? crypto.randomUUID() : null], client);
        if (result.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "Flight departure dates must fall within the trip dates." });
        }
        await client.query("COMMIT");
        res.json({ message: "Event added successfully" });
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        console.log(error);
        res.status(500).json({ error: "Could not add flight." });
    } finally {
        if (client) client.release();
    }
});

app.get("/api/trips/:tripId/flights", requireLogin, requireTripMember, (req, res) => {
  let tripId = req.params.tripId;
  let origin = req.query.origin;
  let travelers = Number(req.query.travelers);

  if (!origin || travelers < 1) {
    res.status(400);
    res.json({
      error: "Invalid flight search",
    });
    return;
  }

  let trip;

  pool
    .query(
      `SELECT id, name AS trip_name, destination, start_date, end_date
    FROM travel_groups
    WHERE id = $1`,
      [tripId],
    )
    .then((result) => {
      if (result.rows.length === 0) {
        res.status(404);
        res.json({
          error: "Trip not found",
        });
        return;
      }

      trip = result.rows[0];

      let destinationName = trip.destination.split(",")[0].trim();

      return axios({
        method: "get",
        url: "https://api.duffel.com/places/suggestions",
        headers: {
          Accept: "application/json",
          "Duffel-Version": "v2",
          Authorization: "Bearer " + env["duffel_token"],
        },
        params: {
          query: destinationName,
        },
      });
    })
    .then((response) => {
      if (!response) {
        return;
      }

      let places = response.data.data;

      if (places.length === 0) {
        res.status(404);
        res.json({
          error: "Destination airport not found",
        });
        return;
      }

      let destination = places[0].iata_code;

      for (let i = 0; i < places.length; i++) {
        if (places[i].type === "city") {
          destination = places[i].iata_code;
          break;
        }
      }

      let passengers = [];

      for (let i = 0; i < travelers; i++) {
        passengers.push({
          type: "adult",
        });
      }

      let startDate = formatDate(trip.start_date);
      let endDate = formatDate(trip.end_date);

      let slices = [
        {
          origin: origin.toUpperCase(),
          destination: destination,
          departure_date: startDate,
        },
      ];

      if (startDate !== endDate) {
        slices.push({
          origin: destination,
          destination: origin.toUpperCase(),
          departure_date: endDate,
        });
      }

      return axios({
        method: "post",
        url: "https://api.duffel.com/air/offer_requests",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Duffel-Version": "v2",
          Authorization: "Bearer " + env["duffel_token"],
        },
        data: {
          data: {
            cabin_class: "economy",
            slices: slices,
            passengers: passengers,
          },
        },
      });
    })
    .then((response) => {
      if (!response) {
        return;
      }

      let offers = response.data.data.offers;
      let flights = [];

      let amount = offers.length;

      if (amount > 10) {
        amount = 10;
      }

      for (let i = 0; i < amount; i++) {
        let offer = offers[i];

        let flight = {
          id: offer.id,
          airline: offer.owner.name,
          price: offer.total_amount,
          currency: offer.total_currency,
          outbound: null,
          returning: null,
        };

        if (offer.slices.length > 0) {
          flight.outbound = getFlightSlice(offer.slices[0]);
        }

        if (offer.slices.length > 1) {
          flight.returning = getFlightSlice(offer.slices[1]);
        }

        flights.push(flight);
      }

      res.json({
        flights: flights,
      });
    })
    .catch((error) => {
      if (error.response) {
        console.log(error.response.data);
      } else {
        console.log(error);
      }

      console.log("ERROR _____________");
      console.log(error);

      res.status(500);
      res.json({
        error: "Unable to search flights",
      });
    });
});

app.get("/api/trips/:tripId/hotels", requireLogin, requireTripMember, (req, res) => {
  let tripId = req.params.tripId;
  let guests = Number(req.query.guests);
  let checkIn = req.query.checkIn;
  let checkOut = req.query.checkOut;

  if (guests < 1) {
    res.status(400);
    res.json({
      error: "Invalid hotel search",
    });
    return;
  }

  if (typeof checkIn !== "string" || typeof checkOut !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) {
    res.status(400).json({ error: "Please enter valid check-in and check-out dates" });
    return;
  }

  let checkInDate = new Date(checkIn + "T00:00:00Z");
  let checkOutDate = new Date(checkOut + "T00:00:00Z");

  if (isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime()) ||
      formatDate(checkInDate) !== checkIn || formatDate(checkOutDate) !== checkOut ||
      checkOut <= checkIn) {
    res.status(400).json({ error: "Check-out must be after a valid check-in date" });
    return;
  }

  pool
    .query(
      `SELECT id, name AS trip_name, destination, start_date, end_date
    FROM travel_groups
    WHERE id = $1`,
      [tripId],
    )
    .then((result) => {
      if (result.rows.length === 0) {
        res.status(404);
        res.json({
          error: "Trip not found",
        });
        return;
      }

      let trip = result.rows[0];

      let startDate = formatDate(trip.start_date);
      let endDate = formatDate(trip.end_date);

      if (checkIn < startDate || checkOut > endDate) {
        res.status(400).json({ error: "Hotel dates must be within the trip dates" });
        return;
      }

      return axios({
        method: "get",
        url: "https://serpapi.com/search",
        params: {
          engine: "google_hotels",
          q: trip.destination + " hotels",
          check_in_date: checkIn,
          check_out_date: checkOut,
          adults: guests,
          currency: "USD",
          gl: "us",
          hl: "en",
          api_key: env["serpapi_key"],
        },
      });
    })
    .then((response) => {
      if (!response) {
        return;
      }

      let results = response.data.properties;
      let hotels = [];

      if (!results) {
        res.json({
          hotels: hotels,
        });
        return;
      }

      let amount = results.length;

      if (amount > 10) {
        amount = 10;
      }

      for (let i = 0; i < amount; i++) {
        let result = results[i];

        let hotel = {
          name: result.name,
          type: result.type,
          hotel_class: result.hotel_class,
          rating: result.overall_rating,
          reviews: result.reviews,
          check_in_time: result.check_in_time,
          check_out_time: result.check_out_time,
          nightly_price: null,
          total_price: null,
          property_token: result.property_token,
        };

        if (result.rate_per_night) {
          hotel.nightly_price = result.rate_per_night.display_price;
        }

        if (result.total_rate) {
          hotel.total_price = result.total_rate.display_price;
        }

        hotels.push(hotel);
      }

      res.json({
        hotels: hotels,
      });
    })
    .catch((error) => {
      if (error.response) {
        console.log(error.response.data);
      } else {
        console.log(error);
      }

      res.status(500);
      res.json({
        error: "Unable to search hotels",
      });
    });
});

function activityDateWithinTrip(value, when, start, end) {
    if (typeof value !== "string") {
        return null;
    }
    let iso = value.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
    let candidates = [];
    if (iso) {
        candidates.push(iso[1]);
    } else {
        let match = value.trim().match(/^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?([a-z]+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/i);
        if (!match) {
            return null;
        }
        let months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
        let month = months.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
        if (!month) {
            return null;
        }
        let contextYear = typeof when === "string" ? when.match(/\b(?:19|20|21)\d{2}\b/) : null;
        let explicitYear = match[3] || (contextYear && contextYear[0]);
        let firstYear = explicitYear ? Number(explicitYear) : Number(start.slice(0, 4));
        let lastYear = explicitYear ? firstYear : Number(end.slice(0, 4));
        for (let year = firstYear; year <= lastYear; year++) {
            candidates.push(String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + match[2].padStart(2, "0"));
        }
    }
    let matches = candidates.filter(function (date) {
        let parsed = new Date(date + "T00:00:00Z");
        return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date && date >= start && date <= end;
    });
    return matches.length === 1 ? matches[0] : null;
}

app.get("/api/trips/:tripId/activities", requireLogin, requireTripMember, (req, res) => {
  let tripId = req.params.tripId;
  let tripStart;
  let tripEnd;

  pool
    .query(
      `SELECT id, name AS trip_name, destination,
           TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
           TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date
    FROM travel_groups
    WHERE id = $1`,
      [tripId],
    )
    .then((result) => {
      if (result.rows.length === 0) {
        res.status(404);
        res.json({
          error: "Trip not found",
        });
        return;
      }

      let trip = result.rows[0];

      tripStart = trip.start_date;
      tripEnd = trip.end_date;
      if (!tripStart || !tripEnd || tripEnd < tripStart || !trip.destination) {
        res.status(400).json({ error: "Set valid trip dates and a destination before searching activities." });
        return;
      }
      let city = trip.destination.split(",")[0].trim();
      let displayDate = function (date) {
        return new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
          month: "long", day: "numeric", year: "numeric", timeZone: "UTC"
        });
      };
      let search = "events in " + city + " from " + displayDate(tripStart) + " to " + displayDate(tripEnd);

      let searchLocation = trip.destination + ", United States";

      return axios({
        method: "get",
        url: "https://serpapi.com/search",
        params: {
          engine: "google",
          q: search,
          hl: "en",
          location: searchLocation,
          api_key: env["serpapi_key"],
        },
      });
    })
    .then((response) => {
      if (!response) {
        return;
      }

      let results = response.data.events_results;
      let emptyMessage = "No activities found for " + tripStart + " to " + tripEnd + ". Events may not be listed yet.";
      let activities = [];

      if (!results) {
        res.json({
          activities: activities,
          message: emptyMessage,
        });
        return;
      }

      for (let i = 0; i < results.length; i++) {
        let result = results[i];

        let rawDate = typeof result.date === "string" ? result.date : result.date && result.date.start_date;
        let when = result.date && typeof result.date === "object" ? result.date.when : null;
        let activityDate = activityDateWithinTrip(rawDate, when, tripStart, tripEnd);
        if (!activityDate) {
          continue;
        }

        let activity = {
          title: result.title,
          date: null,
          time: null,
          venue: null,
          address: null,
          price: null,
          event_token: result.event_token,
        };

        activity.date = activityDate;
        activity.start_date = activityDate;

        if (result.time) {
          activity.time = result.time;
        }

        if (result.venue) {
          if (typeof result.venue === "string") {
            activity.venue = result.venue;
          } else if (result.venue.name) {
            activity.venue = result.venue.name;
          }
        } else if (result.type) {
          activity.venue = result.type;
        }

        if (result.address) {
          if (Array.isArray(result.address)) {
            activity.address = result.address.join(", ");
          } else {
            activity.address = result.address;
          }
        }

        if (result.price) {
          activity.price = result.price;
        }

        activities.push(activity);
      }

      res.json({
        activities: activities,
        message: activities.length ? "" : emptyMessage,
      });
    })
    .catch((error) => {
      if (error.response) {
        console.log(error.response.data);
      } else {
        console.log(error);
      }

      res.status(500);
      res.json({
        error: "Unable to search activities",
      });
    });
});

// Trip details and expenses share the travel routes' membership check.
app.get("/trips/:tripId", requireLogin, requireTripMember, async (req, res) => {
    try {
        let trip = await pool.query("SELECT * FROM travel_groups WHERE id = $1", [req.params.tripId]);
        let members = await pool.query(
            `SELECT users.id, users.username FROM users
             JOIN group_members ON users.id = group_members.user_id
             WHERE group_members.group_id = $1 ORDER BY users.username`, [req.params.tripId]);
        res.json({ trip: trip.rows[0], members: members.rows, userId: req.session.user.id });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: "Could not load trip" });
    }
});

app.get("/trips/:tripId/expenses", requireLogin, requireTripMember, async (req, res) => {
    try {
        let result = await pool.query(
            tripExpenseQuery, [req.params.tripId]);
        res.json({ expenses: result.rows });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: "Could not load expenses" });
    }
});

async function saveExpense(req, res) {
    let { description, category, amount, date, paidBy } = req.body || {};
    let editing = req.method === "PUT";
    let expenseId = Number(req.params.expenseId);

    if (editing && (!Number.isSafeInteger(expenseId) || expenseId < 1)) {
        return res.status(400).json({ error: "Invalid expense" });
    }

    if (typeof description !== "string" || !description.trim() || description.length > 150 ||
        typeof category !== "string" || !category.trim() || category.trim().length > 30 ||
        typeof amount !== "string" || !/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 ||
        !Number.isSafeInteger(paidBy) || paidBy < 1 || typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: "Enter valid expense details and a positive amount with at most two decimal places" });
    }
    let parsed = new Date(date + "T00:00:00Z");
    if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        return res.status(400).json({ error: "Invalid expense date" });
    }
    try {
        let result;
        if (editing) {
            result = await pool.query(
                `UPDATE expenses SET description=$1, category=$2, amount=$3, expense_date=$4, paid_by=$5
                 WHERE id=$6 AND group_id=$7 AND event_id IS NULL
                   AND EXISTS (SELECT 1 FROM group_members WHERE group_id=$7 AND user_id=$5)
                   AND NOT EXISTS (SELECT 1 FROM receipts WHERE expense_id=expenses.id)
                 RETURNING id`,
                [description.trim(), category.trim(), amount, date, paidBy, expenseId, req.params.tripId]
            );
            if (!result.rows.length) {
                return res.status(409).json({
                    error: "Expense not found, payer is not a member, or expense is linked to a receipt. Edit receipt expenses from Receipts."
                });
            }
        } else {
            result = await pool.query(
                `INSERT INTO expenses (group_id, description, category, amount, expense_date, paid_by, created_by)
                 SELECT $1, $2, $3, $4, $5, user_id, $7 FROM group_members
                 WHERE group_id = $1 AND user_id = $6 RETURNING id`,
                [req.params.tripId, description.trim(), category.trim(), amount, date, paidBy, req.session.user.id]
            );
            if (!result.rows.length) {
                return res.status(400).json({ error: "The payer must be a trip member" });
            }
        }
        res.status(editing ? 200 : 201).json({ id: result.rows[0].id });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: "Could not save expense" });
    }
}

app.post("/trips/:tripId/expenses", requireLogin, requireTripMember, saveExpense);
app.put("/trips/:tripId/expenses/:expenseId", requireLogin, requireTripMember, saveExpense);

app.delete("/trips/:tripId/expenses/:expenseId", requireLogin, requireTripMember, async (req, res) => {
    let expenseId = Number(req.params.expenseId);
    if (!Number.isSafeInteger(expenseId) || expenseId < 1) return res.status(400).json({ error: "Invalid expense" });
    try {
        let result = await pool.query("DELETE FROM expenses WHERE id = $1 AND group_id = $2 AND event_id IS NULL AND NOT EXISTS (SELECT 1 FROM receipts WHERE expense_id = expenses.id) RETURNING id",
            [expenseId, req.params.tripId]);
        if (!result.rows.length) return res.status(409).json({ error: "Expense not found or linked to an itinerary event or receipt. Use the matching event or receipt controls." });
        res.json({ message: "Expense deleted" });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: "Could not delete expense" });
    }
});

// Edit itinerary costs and update their linked expense in the same transaction.
app.put("/trips/:tripId/event-expenses/:eventId", requireLogin, requireTripMember, async (req, res) => {
    let id = Number(req.params.eventId);
    let { description, category, amount, date, paidBy } = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1 ||
        typeof description !== "string" || !description.trim() || description.length > 100 ||
        typeof category !== "string" || !category.trim() || category.trim().length > 30 ||
        typeof amount !== "string" || !/^\d{1,8}(\.\d{1,2})?$/.test(amount) ||
        !Number.isSafeInteger(paidBy) || paidBy < 1 ||
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: "Enter valid expense details and an amount of zero or more." });
    }
    let parsed = new Date(date + "T00:00:00Z");
    if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        return res.status(400).json({ error: "Invalid expense date." });
    }
    try {
        // Move both dates by the same number of days to preserve the itinerary duration.
        let result = await saveEventWithExpense(
            `UPDATE events SET event_name=$1, expense_category=$2, total_price=$3, paid_by=$4,
                    start_date=$5::date,
                    end_date=$5::date + GREATEST(0, COALESCE(end_date - start_date, 0))
             WHERE id=$6 AND travel_groups_id=$7
               AND LOWER(events.category) IN ('flight','hotel','excursion','activity','activities')
               AND EXISTS (SELECT 1 FROM group_members WHERE group_id=$7 AND user_id=$4)
               AND EXISTS (SELECT 1 FROM travel_groups WHERE id=$7
                           AND $5::date >= start_date
                           AND $5::date + GREATEST(0, COALESCE(events.end_date - events.start_date, 0)) <= end_date)
             RETURNING id`,
            [description.trim(), category, amount, paidBy, date, id, req.params.tripId]
        );
        if (!result.rows.length) {
            return res.status(400).json({ error: "Event not found, payer is not a member, or the event would fall outside the trip dates." });
        }
        res.json({ id: result.rows[0].id });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Could not update expense." });
    }
});

app.delete("/trips/:tripId/event-expenses/:eventId", requireLogin, requireTripMember, async (req, res) => {
    let id = Number(req.params.eventId);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: "Invalid event." });
    }
    try {
        let result = await pool.query(
            `WITH selected AS (
                SELECT id, flight_group_id FROM events
                WHERE id=$1 AND travel_groups_id=$2
                  AND LOWER(category) IN ('flight','hotel','excursion','activity','activities')
             )
             DELETE FROM events USING selected
             WHERE events.travel_groups_id=$2
               AND (events.id=selected.id OR
                    (LOWER(events.category)='flight' AND events.flight_group_id=selected.flight_group_id))
             RETURNING events.id`,
            [id, req.params.tripId]
        );
        if (!result.rows.length) {
            return res.status(404).json({ error: "Event not found." });
        }
        res.json({ message: "Event removed from expenses and itinerary." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Could not delete event." });
    }
});

// Receipt routes
function getReceiptId(req) {
    let id = Number(req.params.receiptId);
    if (!Number.isSafeInteger(id) || id < 1) {
        throw new Error("Invalid receipt.");
    }
    return id;
}

function validateReceipt(body) {
    let { title, date, category, paidBy, items, tax, tip } = body || {};
    let categories = ["Lodging", "Food", "Transportation", "Activities", "Other"];
    if (typeof title !== "string" || !title.trim() || title.length > 150 ||
        !categories.includes(category) || !Number.isSafeInteger(paidBy) || paidBy < 1 ||
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error("Enter a receipt name, date, category, and payer.");
    }

    let parsed = new Date(date + "T00:00:00Z");
    if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        throw new Error("Invalid receipt date.");
    }

    return {
        title: title.trim(),
        date,
        category,
        paidBy,
        ...calculateReceipt(items, tax, tip)
    };
}

function receiptPhoto(photo) {
    if (photo === undefined || photo === null) {
        return null;
    }
    if (typeof photo !== "string" || photo.length > 7100000) {
        throw new Error("Photo must be a JPG, PNG, or WebP under 5 MB.");
    }

    let match = photo.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) {
        throw new Error("Upload a JPG, PNG, or WebP photo.");
    }

    let bytes = Buffer.from(match[2], "base64");
    if (bytes.length < 12 || bytes.length > 5 * 1024 * 1024) {
        throw new Error("Invalid photo or photo exceeds 5 MB.");
    }

    let valid;
    if (match[1] === "image/jpeg") {
        valid = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    } else if (match[1] === "image/png") {
        valid = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    } else {
        valid = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    }
    if (!valid) {
        throw new Error("The file does not match its image type.");
    }
    return { bytes: bytes, mime: match[1] };
}

// All event categories can be connected to a receipt; each event has one receipt.
app.get("/trips/:tripId/receipt-events", requireLogin, requireTripMember, async (req, res) => {
    try {
        let result = await pool.query(
            `SELECT e.id, e.event_name, e.category, e.expense_category, e.paid_by,
                    TO_CHAR(e.start_date, 'YYYY-MM-DD') AS date, r.id AS receipt_id
             FROM events e
             LEFT JOIN expenses x ON x.event_id=e.id
             LEFT JOIN receipts r ON r.expense_id=x.id
             WHERE e.travel_groups_id=$1 ORDER BY e.start_date, e.id`,
            [req.params.tripId]
        );
        res.json({ events: result.rows });
    } catch (error) {
        res.status(500).json({ error: "Could not load itinerary events." });
    }
});

app.get("/trips/:tripId/receipts", requireLogin, requireTripMember, async (req, res) => {
    try {
        let result = await pool.query(
            `SELECT r.id, r.title, r.category, TO_CHAR(r.receipt_date, 'YYYY-MM-DD') AS date,
                    r.total, r.paid_by, r.created_by, u.username AS payer,
                    (r.photo IS NOT NULL) AS has_photo
             FROM receipts r JOIN users u ON u.id = r.paid_by
             WHERE r.group_id = $1 ORDER BY r.receipt_date DESC, r.id DESC`,
            [req.params.tripId]
        );
        res.json({ receipts: result.rows });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Could not load receipts." });
    }
});

app.get("/trips/:tripId/receipts/:receiptId/photo", requireLogin, requireTripMember, async (req, res) => {
    try {
        let result = await pool.query(
            "SELECT photo, photo_type FROM receipts WHERE id = $1 AND group_id = $2",
            [getReceiptId(req), req.params.tripId]
        );
        if (!result.rows[0] || !result.rows[0].photo) {
            return res.status(404).json({ error: "Photo not found." });
        }
        res.set({
            "Content-Type": result.rows[0].photo_type,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store"
        });
        res.send(result.rows[0].photo);
    } catch (error) {
        res.status(400).json({ error: "Could not load photo." });
    }
});

app.get("/trips/:tripId/receipts/:receiptId", requireLogin, requireTripMember, async (req, res) => {
    try {
        let result = await pool.query(
            `SELECT id, expense_id, (SELECT event_id FROM expenses WHERE expenses.id=receipts.expense_id) AS event_id, title, category, TO_CHAR(receipt_date, 'YYYY-MM-DD') AS date,
                    paid_by, created_by, items, breakdown, (photo IS NOT NULL) AS has_photo
             FROM receipts WHERE id = $1 AND group_id = $2`,
            [getReceiptId(req), req.params.tripId]
        );
        if (!result.rows.length) {
            return res.status(404).json({ error: "Receipt not found." });
        }
        res.json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: "Could not load receipt." });
    }
});

// Keep the receipt and its single linked expense in sync within one transaction.
async function saveReceipt(req, res) {
    let data;
    let photo;
    let id;
    try {
        data = validateReceipt(req.body);
        photo = receiptPhoto(req.body.photo);
        id = req.method === "PUT" ? getReceiptId(req) : null;
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }

    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        let members = await client.query(
            "SELECT user_id FROM group_members WHERE group_id = $1 FOR SHARE",
            [req.params.tripId]
        );
        let allowed = new Set(members.rows.map(function (row) {
            return row.user_id;
        }));
        let invalidAssignee = data.items.some(function (item) {
            return item.members.some(function (userId) {
                return !allowed.has(userId);
            });
        });
        if (!allowed.has(req.session.user.id) || !allowed.has(data.paidBy) || invalidAssignee) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "The payer and selected people must be trip members." });
        }

        let total = (data.totalCents / 100).toFixed(2);
        let expenseId;
        let eventId = req.body.eventId == null || req.body.eventId === "" ? null : Number(req.body.eventId);
        if (eventId !== null && (!Number.isSafeInteger(eventId) || eventId < 1)) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "Select a valid itinerary event." });
        }
        if (id) {
            let existing = await client.query(
                "SELECT expense_id, created_by, (SELECT event_id FROM expenses WHERE expenses.id=receipts.expense_id) AS event_id FROM receipts WHERE id = $1 AND group_id = $2 FOR UPDATE",
                [id, req.params.tripId]
            );
            if (!existing.rows.length || existing.rows[0].created_by !== req.session.user.id) {
                await client.query("ROLLBACK");
                return res.status(403).json({ error: "Only the receipt creator can edit it." });
            }
            expenseId = existing.rows[0].expense_id;
            // Keep an existing receipt attached to its original event.
            eventId = existing.rows[0].event_id;
            await client.query(
                "UPDATE expenses SET description=$1, category=$2, amount=$3, expense_date=$4, paid_by=$5 WHERE id=$6",
                [data.title, data.category, total, data.date, data.paidBy, expenseId]
            );
        } else if (!eventId) {
            let expense = await client.query(
                `INSERT INTO expenses(group_id, description, category, amount, expense_date, paid_by, created_by)
                 VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
                [req.params.tripId, data.title, data.category, total, data.date, data.paidBy, req.session.user.id]
            );
            expenseId = expense.rows[0].id;
        }

        if (eventId) {
            let event = await client.query(
                "SELECT id FROM events WHERE id=$1 AND travel_groups_id=$2 FOR UPDATE",
                [eventId, req.params.tripId]
            );
            if (!event.rows.length) {
                await client.query("ROLLBACK");
                return res.status(400).json({ error: "The event must belong to this trip." });
            }
            let linked = await client.query(
                `SELECT r.id FROM receipts r JOIN expenses x ON x.id=r.expense_id
                 WHERE x.event_id=$1 AND ($2::int IS NULL OR r.id<>$2)`,
                [eventId, id]
            );
            if (linked.rows.length) {
                await client.query("ROLLBACK");
                return res.status(409).json({ error: "This event already has a receipt. Edit that receipt instead." });
            }
            await client.query(
                "UPDATE events SET total_price=$1, paid_by=$2, expense_category=$3 WHERE id=$4",
                [total, data.paidBy, data.category, eventId]
            );
            let expense = await client.query(
                `INSERT INTO expenses(event_id,group_id,description,category,amount,expense_date,paid_by,created_by)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8)
                 ON CONFLICT(event_id) DO UPDATE SET description=EXCLUDED.description,
                     category=EXCLUDED.category, amount=EXCLUDED.amount,
                     expense_date=EXCLUDED.expense_date, paid_by=EXCLUDED.paid_by
                 RETURNING id`,
                [eventId, req.params.tripId, data.title, data.category, total, data.date, data.paidBy, req.session.user.id]
            );
            expenseId = expense.rows[0].id;
        }

        let values = [
            data.title,
            data.category,
            data.date,
            data.paidBy,
            total,
            JSON.stringify(data.items),
            JSON.stringify(data),
            photo ? photo.bytes : null,
            photo ? photo.mime : null
        ];
        if (id) {
            await client.query(
                `UPDATE receipts SET title=$1, category=$2, receipt_date=$3, paid_by=$4, total=$5, items=$6, breakdown=$7,
                 photo=CASE WHEN $10 THEN NULL WHEN $8::bytea IS NOT NULL THEN $8 ELSE photo END,
                 photo_type=CASE WHEN $10 THEN NULL WHEN $8::bytea IS NOT NULL THEN $9 ELSE photo_type END
                 WHERE id=$11`,
                [...values, req.body.removePhoto === true && !photo, id]
            );
        } else {
            let receipt = await client.query(
                `INSERT INTO receipts(title,category,receipt_date,paid_by,total,items,breakdown,photo,photo_type,group_id,expense_id,created_by)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
                [...values, req.params.tripId, expenseId, req.session.user.id]
            );
            id = receipt.rows[0].id;
        }
        await client.query("COMMIT");
        res.status(req.method === "PUT" ? 200 : 201).json({ id: id });
    } catch (error) {
        if (client) {
            await client.query("ROLLBACK");
        }
        console.error(error);
        res.status(500).json({ error: "Could not save receipt." });
    } finally {
        if (client) {
            client.release();
        }
    }
 }

app.post("/trips/:tripId/receipts", requireLogin, requireTripMember, saveReceipt);
app.put("/trips/:tripId/receipts/:receiptId", requireLogin, requireTripMember, saveReceipt);

app.delete("/trips/:tripId/receipts/:receiptId", requireLogin, requireTripMember, async (req, res) => {
    try {
        // The foreign key removes the receipt when its linked expense is deleted.
        let result = await pool.query(
            `WITH target AS (
                SELECT x.id, x.event_id FROM expenses x JOIN receipts r ON r.expense_id=x.id
                WHERE r.id=$1 AND r.group_id=$2 AND r.created_by=$3
             ), reset_event AS (
                UPDATE events SET total_price=NULL, paid_by=NULL
                WHERE id IN (SELECT event_id FROM target) RETURNING id
             )
             DELETE FROM expenses WHERE id IN (SELECT id FROM target) RETURNING id`,
            [getReceiptId(req), req.params.tripId, req.session.user.id]
        );
        if (!result.rows.length) {
            return res.status(403).json({ error: "Receipt not found or only its creator can delete it." });
        }
        res.json({ message: "Receipt and linked expense deleted." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Could not delete receipt." });
    }
});

app.use((error, req, res, next) => {
    if (error.type === "entity.too.large") return res.status(413).json({ error: "Request is too large." });
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid request data." });
    next(error);
});

app.get("/populateEditForm", requireLogin, async (req, res) => {
	let tripId = req.query.tripId;
	console.log("TRIP ID", tripId);
	let getDetailsSql = `
		SELECT 
		name,
		destination,
		start_date,
		end_date,
		starting_budget
		FROM travel_groups WHERE id=($1)
	`;

	let values = [tripId];

	try {
		let result = await pool.query(getDetailsSql, values);
		return res.status(200).json({
			message: "Loaded trip details",
			contents: result.rows
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "Database problems",
		});
	}
});

app.post("/submitEditTrip", requireLogin, async (req, res) => {
	let tripId = req.body.tripId;
	let name = req.body.name;
	let destination = req.body.destination;
	let startDate = req.body.startDate;
	let endDate = req.body.endDate;
	let budget = req.body.budget;

	let updateSql = `
	UPDATE travel_groups SET 
	name=($1),
	destination=($2),
	start_date=($3),
	end_date=($4),
	starting_budget=($5)
	WHERE id=($6)
	`;
	let updateValues = [name, destination, startDate, endDate, budget, tripId];

	try {
		await pool.query(updateSql, updateValues);
		res.status(200).json({
			message: "Edited successfullyy"
		});
	} catch (error) {
		console.log(error);
		res.status(500).json({
			message: "Database problem"
		});
	}
});

app.post("/deleteEditTrip", requireLogin, async (req, res) => {
    let tripId = Number(req.body.tripId);
    if (!Number.isSafeInteger(tripId) || tripId < 1) {
        return res.status(400).json({ message: "Invalid trip." });
    }

    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        let trip = await client.query(
            "SELECT created_by FROM travel_groups WHERE id=$1 FOR UPDATE",
            [tripId]
        );
        if (!trip.rows.length) {
            await client.query("ROLLBACK");
            return res.status(404).json({ message: "Trip not found." });
        }
        if (trip.rows[0].created_by !== req.session.user.id) {
            await client.query("ROLLBACK");
            return res.status(403).json({ message: "Only the trip creator can delete this trip." });
        }

        // Remove dependent records first, including databases created before cascade rules.
        await client.query("DELETE FROM receipts WHERE group_id=$1", [tripId]);
        await client.query("DELETE FROM expenses WHERE group_id=$1", [tripId]);
        await client.query("DELETE FROM user_responsibility WHERE travel_groups_id=$1", [tripId]);
        await client.query("DELETE FROM events WHERE travel_groups_id=$1", [tripId]);
        await client.query("DELETE FROM group_members WHERE group_id=$1", [tripId]);
        await client.query("DELETE FROM travel_groups WHERE id=$1", [tripId]);
        await client.query("COMMIT");
        res.status(200).json({ message: "Deleted successfully" });
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        console.error(error);
        res.status(500).json({ message: "Could not delete trip." });
    } finally {
        if (client) client.release();
    }
});

app.post("/deleteMember", requireLogin, async (req, res) => {
	let tripId = req.body.tripId;
  	let userId = req.session.user.id;
	let deleteId = req.body.memberId;

	let deleteSql = `
	DELETE FROM
	group_members
	WHERE (group_id=($1) AND user_id=($2))
	`;
	let deleteValues = [tripId, deleteId];

	try {
		await pool.query(deleteSql, deleteValues);
		res.status(200).json({
			message: "Deleted successfully",
			deleteSelf: Number(deleteId) === Number(userId)
		});
	} catch (error) {
		console.log(error);
		res.status(500).json({
			message: "Database problems"
		});
	}
});

app.post("/account/deleteFriend", requireLogin, async (req, res) => {
  	let userId = req.session.user.id;
	let deleteId = req.body.id;

	let deleteSql = `
	DELETE FROM
	friends 
	WHERE
	(user1=($1) AND user2=($2))
	`;
	let deleteValues = [Number(userId), Number(deleteId)].sort();
	console.log(deleteValues);

	try {
		await pool.query(deleteSql, deleteValues);
		res.status(200).json({
			message: "Success"
		});
	} catch (error) {
		console.log(error);
		res.status(500).json({
			message: "Database problems"
		});
	}
});

app.get("/autoPopulateFriends", requireLogin, async (req, res) => {
	let userId = req.session.user.id;
	let getFriendsSql = `
	SELECT CASE WHEN user1=($1) THEN user2 ELSE user1 END AS id
	FROM friends WHERE ((user1=($1) OR user2=($1)) AND status='accepted')
	`;
	let getFriendsValues = [userId];

	let friends = [];
	try {
		let result = await pool.query(getFriendsSql, getFriendsValues);
		if (result.rowCount === 0) {
			return res.status(200).json({
				message: "Success",
				contents: result.rows
			});
		}
		let contents = result.rows;
		for (let [key, value] of Object.entries(contents)) {
			friends.push(value["id"]);
		}

	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

	let getFriendsInfoSql = `SELECT username FROM users WHERE id=ANY($1)`;
	let getFriendsInfoValues = [friends];

	try {
		let result = await pool.query(getFriendsInfoSql, getFriendsInfoValues);
		console.log(result.rows);
		return res.status(200).json({
			message: "Success",
			contents: result.rows
		});
	} catch (error) {
		console.log(error);
		return res.status(500).json({
			message: "DB Problems"
		});
	}

});

app.listen(port, "0.0.0.0", () => {
    console.log(`Listening on port ${port}`);
});
