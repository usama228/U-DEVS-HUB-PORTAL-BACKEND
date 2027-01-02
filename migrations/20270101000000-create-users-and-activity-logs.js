module.exports = {
  up: (queryInterface, { DataTypes }) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        'users',
        {
          id: { type: DataTypes.UUID, primaryKey: true },
          role: { type: DataTypes.ENUM('admin', 'hr', 'instructor', 'student', 'customer'), allowNull: false },
          full_name: { type: DataTypes.STRING(255), allowNull: false },
          email: { type: DataTypes.STRING(255), allowNull: false, unique: true },
          password_hash: { type: DataTypes.STRING(255), allowNull: false },
          phone: DataTypes.STRING(15),
          guardian_phone: DataTypes.STRING(15),
          linkedin_url: DataTypes.STRING(500),
          cnic_number: { type: DataTypes.STRING(15), unique: true },
          photo_path: DataTypes.STRING(500),
          cnic_front_path: DataTypes.STRING(500),
          cnic_back_path: DataTypes.STRING(500),
          company_name: DataTypes.STRING(255),
          interest: DataTypes.ENUM('services', 'courses', 'both'),
          status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
          deactivated_at: DataTypes.DATE,
          failed_login_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
          locked_until: DataTypes.DATE,
          token_version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
          last_login_at: DataTypes.DATE,
          created_by: {
            type: DataTypes.UUID,
            references: { model: 'users', key: 'id' },
            onDelete: 'RESTRICT',
            onUpdate: 'CASCADE',
          },
          created_at: { type: DataTypes.DATE, allowNull: false },
          updated_at: { type: DataTypes.DATE, allowNull: false },
          deleted_at: DataTypes.DATE,
        },
        { transaction }
      );
      for (const column of ['role', 'status', 'created_by']) {
        await queryInterface.addIndex('users', [column], { transaction });
      }

      await queryInterface.createTable(
        'activity_logs',
        {
          id: { type: DataTypes.UUID, primaryKey: true },
          // Empty when the system did it, for example the CNIC clean-up
          actor_id: {
            type: DataTypes.UUID,
            references: { model: 'users', key: 'id' },
            onDelete: 'RESTRICT',
            onUpdate: 'CASCADE',
          },
          module: { type: DataTypes.STRING(50), allowNull: false },
          action: { type: DataTypes.STRING(50), allowNull: false },
          entity_type: DataTypes.STRING(50),
          entity_id: DataTypes.UUID,
          message: { type: DataTypes.TEXT, allowNull: false },
          meta: DataTypes.JSONB,
          ip: DataTypes.STRING(64),
          created_at: { type: DataTypes.DATE, allowNull: false },
        },
        { transaction }
      );
      for (const column of ['actor_id', 'module', 'created_at']) {
        await queryInterface.addIndex('activity_logs', [column], { transaction });
      }
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('activity_logs', { transaction });
      await queryInterface.dropTable('users', { transaction });
      for (const name of ['enum_users_role', 'enum_users_interest', 'enum_users_status']) {
        await queryInterface.sequelize.query(`DROP TYPE IF EXISTS "${name}"`, { transaction });
      }
    }),
};
